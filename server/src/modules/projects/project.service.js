
const repo = require('./project.repository');
const activity = require('../activity/activity.service');
const AppError = require('../../shared/errors/AppError');
const policy = require('../../policies/project.policy');

const ISSUE_STATUSES = ['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE'];

const withProgress = (p, completed) => {
  const total = p._count.issues;

  return {
    ...p,
    progress: total ? Math.round((completed / total) * 100) : 0,
    completedIssues: completed,
  };
};

const assertWritable = (project) => {
  if (!policy.isWritable(project)) {
    throw AppError.conflict('Project is archived and read-only');
  }
};

const buildWhere = (orgId, { status, q } = {}) => ({
  organizationId: orgId,
  ...(status && { status }),
  ...(q && {
    OR: [
      { name: { contains: q, mode: 'insensitive' } },
      { key: { contains: q, mode: 'insensitive' } },
    ],
  }),
});

const buildOrder = ({ sort = 'createdAt', order } = {}) => {
  const dir = order || (sort === 'name' ? 'asc' : 'desc');

  return [
    sort === 'deadline'
      ? { deadline: { sort: dir, nulls: 'last' } }
      : { [sort]: dir },
    { id: 'asc' },
  ];
};

const duplicateKey = (e, key) =>
  e?.code === 'P2002'
    ? AppError.conflict(
        `A project with key ${key} already exists in this organization`
      )
    : e;

module.exports = {
  // pg = { skip, take } when the caller asked for a page;
  // otherwise everything (legacy behaviour).
  async list(orgId, query = {}, pg) {
    const where = buildWhere(orgId, query);

    const [projects, total] = await Promise.all([
      repo.list(
        where,
        buildOrder(query),
        pg ? { skip: pg.skip, take: pg.take } : {}
      ),
      pg ? repo.count(where) : null,
    ]);

    const done = Object.fromEntries(
      (
        await repo.doneCounts(
          orgId,
          projects.map((p) => p.id)
        )
      ).map((d) => [d.projectId, d._count])
    );

    return {
      items: projects.map((p) => withProgress(p, done[p.id] || 0)),
      total: total ?? projects.length,
    };
  },

  async get(orgId, id) {
    const project = await repo.find(orgId, id);

    if (!project) {
      throw AppError.notFound('Project not found');
    }

    const rows = await repo.statusCounts(orgId, id);

    const issuesByStatus = Object.fromEntries(
      ISSUE_STATUSES.map((s) => [s, 0])
    );

    for (const r of rows) {
      issuesByStatus[r.status] = r._count;
    }

    return {
      ...withProgress(project, issuesByStatus.DONE),
      issuesByStatus,
    };
  },

  async create(org, userId, { name, key, description, deadline }) {
    let project;

    try {
      project = await repo.create({
        organizationId: org.id,
        name,
        key,
        description,
        deadline,
      });
    } catch (e) {
      throw duplicateKey(e, key);
    }

    await activity.record({
      organizationId: org.id,
      actorId: userId,
      entityType: 'PROJECT',
      entityId: project.id,
      action: 'CREATED',
      metadata: { name: project.name },
    });

    return project;
  },

  // `project` is the org-scoped record loaded by authorizeProject.
  // Archived projects are read-only except when restored.
  async update(org, userId, project, { status, ...fields }) {
    const keys = Object.keys(fields);
    const statusChanged =
      status !== undefined && status !== project.status;

    if (
      policy.isArchived(project) &&
      keys.length &&
      status !== 'ACTIVE'
    ) {
      throw AppError.conflict(
        'Project is archived; restore it before editing'
      );
    }

    if (!statusChanged && !keys.length) {
      return project;
    }

    const updated = await repo.update(org.id, project.id, {
      ...fields,
      ...(statusChanged && { status }),
    });

    const log = (action, metadata) =>
      activity.record({
        organizationId: org.id,
        actorId: userId,
        entityType: 'PROJECT',
        entityId: project.id,
        action,
        metadata,
      });

    if (statusChanged) {
      await log(
        status === 'ARCHIVED' ? 'ARCHIVED' : 'RESTORED',
        { name: updated.name }
      );
    }

    if (keys.length) {
      await log('UPDATED', { fields: keys });
    }

    return updated;
  },

  archive(org, userId, project) {
    return this.update(org, userId, project, {
      status: 'ARCHIVED',
    });
  },

  restore(org, userId, project) {
    return this.update(org, userId, project, {
      status: 'ACTIVE',
    });
  },

  async remove(org, userId, project) {
    await repo.remove(org.id, project.id);

    await activity.record({
      organizationId: org.id,
      actorId: userId,
      entityType: 'PROJECT',
      entityId: project.id,
      action: 'DELETED',
      metadata: {
        name: project.name,
        key: project.key,
      },
    });
  },

  members: (orgId, projectId) =>
    repo.members(orgId, projectId),

  async addMember(org, userId, project, membershipId) {
    assertWritable(project);

    const membership = await repo.findMembership(
      org.id,
      membershipId
    );

    if (!membership) {
      throw AppError.badRequest(
        'Membership not in this organization'
      );
    }

    let added;

    try {
      // Pass organizationId explicitly: ProjectMember requires it.
      added = await repo.addMember(
        org.id,
        project.id,
        membershipId
      );
    } catch (e) {
      if (e?.code === 'P2002') {
        throw AppError.conflict(
          'Already a member of this project'
        );
      }

      throw e;
    }

    await activity.record({
      organizationId: org.id,
      actorId: userId,
      entityType: 'PROJECT',
      entityId: project.id,
      action: 'UPDATED',
      metadata: {
        fields: ['members'],
        added: membership.userId,
      },
    });

    return added;
  },

  async removeMember(org, userId, project, membershipId) {
    assertWritable(project);

    const r = await repo.removeMember(
      org.id,
      project.id,
      membershipId
    );

    if (!r.count) {
      throw AppError.notFound('Project member not found');
    }

    await activity.record({
      organizationId: org.id,
      actorId: userId,
      entityType: 'PROJECT',
      entityId: project.id,
      action: 'UPDATED',
      metadata: {
        fields: ['members'],
        removedMembershipId: membershipId,
      },
    });
  },
};
