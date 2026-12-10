
// Pull request / push webhook handling. Both handlers take a Prisma TRANSACTION client and are called by
// github/webhook.processor.js, which commits their writes together with the "delivery processed" mark.
// Inside the transaction there is only database work: realtime events and cache invalidation are written to the
// transactional outbox and published after commit.
const repo = require('./pullRequest.repository');
const logic = require('./pullRequest.logic');
const { advisoryLock } = require('./pullRequest.locks');
const linking = require('../github/github.linking');
const activity = require('../activity/activity.service');
const issueRepo = require('../issues/issue.repository');
const outbox = require('../../infrastructure/outbox');
const notifications = require('../notifications/notification.service');
const EV = require('../../infrastructure/sockets/socketEvents');

const MAX_CAS_ATTEMPTS = 3;

/**
 * Moves an issue (as the system) with compare-and-set, so a user dragging the card at the same moment is never
 * overwritten: if the row changed between our read and write we re-read and re-decide; if it keeps changing we leave it.
 * `decide(issue)` returns the wanted status or null.
 */
async function transitionIssue(tx, orgId, issueId, { decide, branchName }) {
  for (let i = 0; i < MAX_CAS_ATTEMPTS; i += 1) {
    const issue = await tx.issue.findFirst({
      where: { id: issueId, organizationId: orgId },
    });

    if (!issue) return null;

    const wanted = decide(issue);
    const data = {};

    if (wanted && wanted !== issue.status) {
      const last = await tx.issue.aggregate({
        where: {
          projectId: issue.projectId,
          status: wanted,
        },
        _max: { position: true },
      });

      Object.assign(data, {
        status: wanted,
        completedAt: wanted === 'DONE' ? new Date() : null,
        position: (last._max.position ?? 0) + 1,
      });
    }

    if (branchName && !issue.branchName) {
      data.branchName = branchName;
    }

    if (!Object.keys(data).length) {
      return {
        issue,
        before: issue,
        changed: false,
        statusChanged: false,
        branchSet: false,
      };
    }

    const { count } = await tx.issue.updateMany({
      where: {
        id: issue.id,
        organizationId: orgId,
        status: issue.status,
        branchName: issue.branchName,
      },
      data,
    });

    if (count === 1) {
      const updated = await tx.issue.findFirst({
        where: { id: issue.id, organizationId: orgId },
        include: issueRepo.include,
      });

      return {
        issue: updated,
        before: issue,
        changed: true,
        statusChanged: Boolean(data.status),
        branchSet: Boolean(data.branchName),
      };
    }
  }

  return {
    issue: null,
    changed: false,
    statusChanged: false,
    branchSet: false,
    conflict: true,
  };
}

const statusActivity = (before, to) => ({
  action: to === 'DONE' ? 'COMPLETED' : 'STATUS_CHANGED',
  metadata: { from: before.status, to },
});

const record = (tx, orgId, issueId, action, metadata) =>
  activity.record(
    {
      organizationId: orgId,
      actorId: null,
      entityType: 'ISSUE',
      entityId: issueId,
      action,
      metadata,
    },
    tx
  );

async function handlePullRequest(tx, payload, { deliveryId } = {}) {
  const pr = payload?.pull_request;

  if (!pr || !Number.isSafeInteger(pr.number)) {
    return { ignored: 'malformed payload' };
  }

  const ctx = await linking.resolveRepository(tx, payload);

  if (!ctx) {
    return { ignored: 'unknown installation or repository' };
  }

  const { orgId, repo: repoRow } = ctx;

  await advisoryLock(tx, `pr:${repoRow.id}:${pr.number}`);

  const action = payload.action;
  const state = logic.derivePrState(pr);
  const draft = Boolean(pr.draft);
  const incomingUpdatedAt = logic.parseGithubDate(pr.updated_at);

  const where = {
    repositoryId_number: {
      repositoryId: repoRow.id,
      number: pr.number,
    },
  };

  const existing = await tx.pullRequest.findUnique({ where });

  const verdict = logic.assessOrder({
    existing,
    incomingState: state,
    incomingUpdatedAt,
    action,
  });

  if (verdict.stale) {
    return {
      ignored: 'stale event',
      reason: verdict.reason,
    };
  }

  // Keep an existing link stable; otherwise match branch / title / "closes KEY-1" (tenant-scoped).
  let issueId = null;

  if (existing?.issueId) {
    issueId = (
      await tx.issue.findFirst({
        where: {
          id: existing.issueId,
          organizationId: orgId,
        },
        select: { id: true },
      })
    )?.id ?? null;
  }

  if (!issueId) {
    issueId = (
      await linking
        .createIssueResolver(tx, orgId)
        .resolve(
          logic.candidateKeys({
            branch: pr.head?.ref,
            title: pr.title,
            body: pr.body,
          })
        )
    )?.id ?? null;
  }

  if (issueId) {
    await advisoryLock(tx, `issue:${issueId}`);
  }

  const keepTs =
    incomingUpdatedAt &&
    (!existing?.githubUpdatedAt ||
      incomingUpdatedAt >= existing.githubUpdatedAt);

  const data = {
    title: String(pr.title ?? '').slice(0, 1000),
    state,
    isDraft: draft,
    url: pr.html_url,
    branchName: pr.head?.ref ?? null,
    authorLogin: pr.user?.login ?? null,
    mergedAt: pr.merged_at ? new Date(pr.merged_at) : null,
    issueId,
    githubUpdatedAt: keepTs
      ? incomingUpdatedAt
      : existing?.githubUpdatedAt ?? null,
  };

  const row = await tx.pullRequest.upsert({
    where,
    update: data,
    create: {
      // Required by the tenant-safe Repository composite foreign key.
      organizationId: orgId,
      repositoryId: repoRow.id,
      number: pr.number,
      ...data,
    },
  });

  const meta = {
    via: 'github',
    deliveryId,
    prNumber: pr.number,
    prTitle: pr.title,
    repo: repoRow.fullName,
  };

  const events = [
    outbox.realtime(orgId, EV.PULL_REQUEST_UPDATED, {
      id: row.id,
      number: row.number,
      state: row.state,
      issueId,
      repositoryId: repoRow.id,
    }),
    outbox.invalidateCache(`analytics:${orgId}`),
  ];

  let issueStatus = null;

  if (issueId) {
    const newlyLinked = existing?.issueId !== issueId;

    const otherOpenPrs = await tx.pullRequest.count({
      where: {
        issueId,
        state: 'OPEN',
        id: { not: row.id },
      },
    });

    const act = logic.effectiveAction({
      action,
      state,
      newlyLinked,
    });

    const res = await transitionIssue(tx, orgId, issueId, {
      branchName: pr.head?.ref,
      decide: (issue) =>
        logic.decideTransition({
          action: act,
          state,
          draft,
          issueStatus: issue.status,
          otherOpenPrs,
        }),
    });

    if (res?.issue || res?.conflict) {
      if (newlyLinked) {
        await record(tx, orgId, issueId, 'PR_LINKED', meta);
      }

      if (res.statusChanged) {
        issueStatus = res.issue.status;

        const a = statusActivity(res.before, issueStatus);

        await record(tx, orgId, issueId, a.action, {
          ...a.metadata,
          ...meta,
        });

        // Notify only on the delivery that actually completed the issue,
        // so retries/replays cannot notify twice.
        if (
          issueStatus === 'DONE' &&
          state === 'MERGED' &&
          action === 'closed'
        ) {
          const targets = [
            ...new Set(
              [res.issue.assigneeId, res.issue.reporterId].filter(Boolean)
            ),
          ];

          for (const userId of targets) {
            const n = await notifications.notify(
              userId,
              'PR_MERGED',
              {
                issueId,
                title: res.issue.title,
                prNumber: pr.number,
                organizationId: orgId,
              },
              {
                tx,
                organizationId: orgId,
                dedupeKey: `PR_MERGED:${issueId}:${pr.number}`,
              }
            );

            if (n) {
              events.push(outbox.dispatchNotification(n.id));
            }
          }
        }
      }

      events.push(
        outbox.realtime(
          orgId,
          EV.ISSUE_UPDATED,
          res.changed ? res.issue : { id: issueId }
        )
      );
    }
  }

  await outbox.enqueueMany(tx, events);

  return {
    pullRequest: row.id,
    issue: issueId,
    issueStatus,
  };
}

// Commits and new branches. Commits are stored once per (repository, sha);
// an issue only gets an activity entry for commits it has not seen before,
// so redelivery / replay never duplicates it.
async function handlePush(tx, payload, { deliveryId } = {}) {
  const ref = String(payload?.ref || '');

  if (!ref.startsWith('refs/heads/')) {
    return { ignored: 'not a branch push' };
  }

  if (payload.deleted) {
    return { ignored: 'branch deleted' };
  }

  const commits = logic.normalizeCommits(payload.commits);
  const created = Boolean(payload.created);

  if (!created && !commits.length) {
    return { ignored: 'nothing to record' };
  }

  const ctx = await linking.resolveRepository(tx, payload);

  if (!ctx) {
    return { ignored: 'unknown installation or repository' };
  }

  const { orgId, repo: repoRow } = ctx;
  const branch = ref.slice('refs/heads/'.length);

  await advisoryLock(tx, `push:${repoRow.id}`);

  const resolver = linking.createIssueResolver(tx, orgId);
  const branchIssue = await resolver.resolve(logic.extractKeys(branch));

  for (const commit of commits) {
    commit.issue =
      (await resolver.resolve(logic.extractKeys(commit.message))) ??
      branchIssue;
  }

  const known = new Set(
    (
      await tx.commit.findMany({
        where: {
          repositoryId: repoRow.id,
          sha: { in: commits.map((commit) => commit.sha) },
        },
        select: { sha: true },
      })
    ).map((commit) => commit.sha)
  );

  const fresh = commits.filter((commit) => !known.has(commit.sha));

  if (fresh.length) {
    await tx.commit.createMany({
      data: fresh.map((commit) => ({
        // Required by the tenant-safe Repository composite foreign key.
        organizationId: orgId,
        repositoryId: repoRow.id,
        issueId: commit.issue?.id ?? null,
        sha: commit.sha,
        message: commit.message,
        authorLogin: commit.authorLogin,
        authorName: commit.authorName,
        committedAt: commit.committedAt,
        url: commit.url,
        branchName: branch,
      })),
      skipDuplicates: true,
    });
  }

  const freshByIssue = new Map();

  for (const commit of fresh) {
    if (commit.issue) {
      freshByIssue.set(commit.issue.id, [
        ...(freshByIssue.get(commit.issue.id) ?? []),
        commit,
      ]);
    }
  }

  const touched = [
    ...new Set([
      ...freshByIssue.keys(),
      ...(created && branchIssue ? [branchIssue.id] : []),
    ]),
  ].sort();

  const events = [];
  const results = [];

  for (const issueId of touched) {
    await advisoryLock(tx, `issue:${issueId}`);

    const mine = freshByIssue.get(issueId) ?? [];
    const isBranchIssue = created && branchIssue?.id === issueId;

    const meta = {
      via: 'github',
      deliveryId,
      branch,
      repo: repoRow.fullName,
    };

    const res = await transitionIssue(tx, orgId, issueId, {
      branchName: isBranchIssue ? branch : null,
      decide: (issue) =>
        issue.status === 'TODO' ? 'IN_PROGRESS' : null,
    });

    if (!res?.issue) continue;

    if (res.statusChanged) {
      const a = statusActivity(res.before, res.issue.status);

      await record(tx, orgId, issueId, a.action, {
        ...a.metadata,
        ...meta,
      });
    }

    if (isBranchIssue && (res.statusChanged || res.branchSet)) {
      await record(tx, orgId, issueId, 'BRANCH_CREATED', meta);
    }

    if (mine.length) {
      await record(tx, orgId, issueId, 'COMMITS_PUSHED', {
        ...meta,
        count: mine.length,
        shas: mine.slice(0, 5).map((commit) => commit.sha.slice(0, 7)),
        headMessage: mine[mine.length - 1].message
          .split('\n')[0]
          .slice(0, 120),
      });
    }

    events.push(
      outbox.realtime(
        orgId,
        EV.ISSUE_UPDATED,
        res.changed ? res.issue : { id: issueId }
      )
    );

    results.push(issueId);
  }

  if (results.length || fresh.length) {
    events.push(outbox.invalidateCache(`analytics:${orgId}`));
  }

  await outbox.enqueueMany(tx, events);

  return {
    branch,
    newCommits: fresh.length,
    issues: results,
  };
}

module.exports = {
  forIssue: repo.forIssue,
  listForOrg: repo.listForOrg,
  handlePullRequest,
  handlePush,
  transitionIssue,
};
