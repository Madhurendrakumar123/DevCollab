
/* eslint-disable no-console */
// Development seed. Idempotent: safe to run repeatedly.
// Refuses to run in production unless SEED_ALLOW_PRODUCTION=true.

require('dotenv').config();

const prisma = require('../src/infrastructure/database/prisma');
const bcrypt = require('bcryptjs');

const PASSWORD = 'Password123!';

async function user(email, name, passwordHash) {
  return prisma.user.upsert({
    where: { email },
    update: {},
    create: {
      email,
      name,
      passwordHash,
      emailVerified: true,
    },
  });
}

async function member(userId, organizationId, role) {
  return prisma.membership.upsert({
    where: {
      userId_organizationId: { userId, organizationId },
    },
    update: { role },
    create: { userId, organizationId, role },
  });
}

async function seedIssues(org, project, reporterId, assigneeId, rows) {
  const existingCount = await prisma.issue.count({
    where: {
      organizationId: org.id,
      projectId: project.id,
    },
  });

  if (existingCount > 0) return [];

  const created = [];

  for (const [i, [title, status, priority]] of rows.entries()) {
    created.push(
      await prisma.issue.create({
        data: {
          organizationId: org.id,
          projectId: project.id,
          number: i + 1,
          title,
          status,
          priority,
          position: i,
          reporterId,
          assigneeId,
          branchName: `${project.key.toLowerCase()}-${i + 1}-${title
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '')}`,
          completedAt: status === 'DONE' ? new Date() : null,
        },
      })
    );
  }

  await prisma.project.update({
    where: { id: project.id },
    data: { issueCounter: rows.length },
  });

  return created;
}

async function main() {
  if (
    process.env.NODE_ENV === 'production' &&
    process.env.SEED_ALLOW_PRODUCTION !== 'true'
  ) {
    throw new Error(
      'Refusing to seed a production database (set SEED_ALLOW_PRODUCTION=true to override).'
    );
  }

  const passwordHash = await bcrypt.hash(PASSWORD, 10);

  // ---- Users (all share PASSWORD) ----
  const owner = await user(
    'owner@devcollab.dev',
    'Olivia Owner',
    passwordHash
  );
  const admin = await user(
    'admin@devcollab.dev',
    'Adam Admin',
    passwordHash
  );
  const dev = await user(
    'dev@devcollab.dev',
    'Dev Member',
    passwordHash
  );
  const viewer = await user(
    'viewer@devcollab.dev',
    'Vera Viewer',
    passwordHash
  );
  const other = await user(
    'other@devcollab.dev',
    'Otto Outsider',
    passwordHash
  );

  // ---- Org 1: Acme ----
  const acme = await prisma.organization.upsert({
    where: { slug: 'acme' },
    update: {},
    create: { name: 'Acme Inc', slug: 'acme' },
  });

  const acmeMembers = {};

  for (const [u, role] of [
    [owner, 'OWNER'],
    [admin, 'ADMIN'],
    [dev, 'MEMBER'],
    [viewer, 'VIEWER'],
  ]) {
    acmeMembers[u.email] = await member(u.id, acme.id, role);
  }

  const platform = await prisma.project.upsert({
    where: {
      organizationId_key: {
        organizationId: acme.id,
        key: 'DEV',
      },
    },
    update: {},
    create: {
      organizationId: acme.id,
      key: 'DEV',
      name: 'Platform',
      description: 'Core platform work',
    },
  });

  const web = await prisma.project.upsert({
    where: {
      organizationId_key: {
        organizationId: acme.id,
        key: 'WEB',
      },
    },
    update: {},
    create: {
      organizationId: acme.id,
      key: 'WEB',
      name: 'Website',
      description: 'Marketing site',
      status: 'ARCHIVED',
    },
  });

  // ProjectMember.organizationId is mandatory and enforces
  // that project and membership belong to the same organization.
  for (const m of [
    acmeMembers['owner@devcollab.dev'],
    acmeMembers['dev@devcollab.dev'],
  ]) {
    await prisma.projectMember.upsert({
      where: {
        projectId_membershipId: {
          projectId: platform.id,
          membershipId: m.id,
        },
      },
      update: {},
      create: {
        organizationId: acme.id,
        projectId: platform.id,
        membershipId: m.id,
      },
    });
  }

  const labels = {};

  for (const [name, color] of [
    ['bug', '#ef4444'],
    ['feature', '#22c55e'],
    ['chore', '#64748b'],
  ]) {
    labels[name] = await prisma.label.upsert({
      where: {
        organizationId_name: {
          organizationId: acme.id,
          name,
        },
      },
      update: {},
      create: {
        organizationId: acme.id,
        name,
        color,
      },
    });
  }

  const issues = await seedIssues(acme, platform, owner.id, dev.id, [
    ['Set up CI pipeline', 'DONE', 'HIGH'],
    ['Design auth flow', 'IN_REVIEW', 'HIGH'],
    ['Kanban drag and drop', 'IN_PROGRESS', 'MEDIUM'],
    ['GitHub webhook handler', 'TODO', 'URGENT'],
    ['Fix flaky notification test', 'TODO', 'LOW'],
  ]);

  if (issues.length) {
    const labelAssignments = [
      ['chore', 0],
      ['feature', 1],
      ['feature', 2],
      ['feature', 3],
      ['bug', 4],
    ];

    for (const [name, idx] of labelAssignments) {
      await prisma.issueLabel.create({
        data: {
          organizationId: acme.id,
          issueId: issues[idx].id,
          labelId: labels[name].id,
        },
      });
    }

    await prisma.comment.createMany({
      data: [
        {
          issueId: issues[1].id,
          authorId: owner.id,
          body: 'Please add refresh-token rotation before merging.',
        },
        {
          issueId: issues[1].id,
          authorId: dev.id,
          body: 'Done - see the linked pull request.',
        },
      ],
    });

    // ---- GitHub: installation -> repository -> pull request ----
    const installation = await prisma.githubInstallation.upsert({
      where: { installationId: 1000001n },
      update: {},
      create: {
        organizationId: acme.id,
        installationId: 1000001n,
        accountLogin: 'acme-inc',
        accountType: 'Organization',
        installedById: owner.id,
      },
    });

    const repository = await prisma.repository.upsert({
      where: {
        organizationId_githubId: {
          organizationId: acme.id,
          githubId: 2000001n,
        },
      },
      update: {},
      create: {
        organizationId: acme.id,
        projectId: platform.id,
        githubId: 2000001n,
        fullName: 'acme-inc/platform',
        installationId: installation.installationId,
      },
    });

    await prisma.pullRequest.upsert({
      where: {
        repositoryId_number: {
          repositoryId: repository.id,
          number: 1,
        },
      },
      update: {},
      create: {
        organizationId: acme.id,
        repositoryId: repository.id,
        issueId: issues[1].id,
        number: 1,
        title: 'DEV-2 Design auth flow',
        state: 'OPEN',
        branchName: issues[1].branchName,
        url: 'https://github.com/acme-inc/platform/pull/1',
        authorLogin: 'dev-member',
      },
    });

    await prisma.notification.createMany({
      data: [
        {
          userId: dev.id,
          type: 'ISSUE_ASSIGNED',
          payload: {
            issueId: issues[3].id,
            key: 'DEV-4',
            title: issues[3].title,
          },
        },
        {
          userId: owner.id,
          type: 'COMMENT_ADDED',
          payload: {
            issueId: issues[1].id,
            key: 'DEV-2',
          },
          readAt: new Date(),
        },
      ],
    });

    await prisma.activity.createMany({
      data: issues.map((issue) => ({
        organizationId: acme.id,
        actorId: owner.id,
        entityType: 'ISSUE',
        entityId: issue.id,
        action: 'CREATED',
        metadata: { number: issue.number },
      })),
    });
  }

  // A pending invitation (raw token is not recoverable).
  await prisma.invitation.upsert({
    where: { tokenHash: 'seed-invitation-token-hash' },
    update: {},
    create: {
      organizationId: acme.id,
      email: 'invitee@devcollab.dev',
      role: 'MEMBER',
      tokenHash: 'seed-invitation-token-hash',
      expiresAt: new Date(Date.now() + 7 * 864e5),
    },
  });

  // ---- Org 2: Globex ----
  const globex = await prisma.organization.upsert({
    where: { slug: 'globex' },
    update: {},
    create: { name: 'Globex Corp', slug: 'globex' },
  });

  await member(other.id, globex.id, 'OWNER');

  const secret = await prisma.project.upsert({
    where: {
      organizationId_key: {
        organizationId: globex.id,
        key: 'SEC',
      },
    },
    update: {},
    create: {
      organizationId: globex.id,
      key: 'SEC',
      name: 'Secret',
      description: 'Must never be visible to Acme users',
    },
  });

  await seedIssues(globex, secret, other.id, other.id, [
    ['Globex-only issue', 'TODO', 'MEDIUM'],
  ]);

  console.log('Seeded.');
  console.log(`  Password for every user: ${PASSWORD}`);
  console.log(
    '  acme   : owner@ (OWNER), admin@ (ADMIN), dev@ (MEMBER), viewer@ (VIEWER) @devcollab.dev'
  );
  console.log(
    '  globex : other@devcollab.dev (OWNER) - not a member of acme'
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
