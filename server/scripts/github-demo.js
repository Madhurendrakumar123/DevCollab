#!/usr/bin/env node

// Simulates GitHub for local testing: creates a fake installation + repository
// for the seeded "acme" org and sends properly SIGNED webhooks to your running API.
//
//   node scripts/github-demo.js setup
//   node scripts/github-demo.js branch
//   node scripts/github-demo.js open
//   node scripts/github-demo.js merge
//   node scripts/github-demo.js all
//   node scripts/github-demo.js reset
//
// Needs GITHUB_WEBHOOK_SECRET in server/.env and the API running.

require('dotenv').config();

const crypto = require('crypto');
const prisma = require('../src/infrastructure/database/prisma');

const API =
  process.env.DEMO_API_URL ||
  `http://localhost:${process.env.PORT || 4000}`;

const SECRET = process.env.GITHUB_WEBHOOK_SECRET;
const INSTALLATION_ID = 9990001n;

const REPO = {
  id: 9990002,
  full_name: 'acme-demo/platform',
  private: false,
};

const BRANCH = 'feat/dev-4-github-webhook-handler';
const PR_NUMBER = 7;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function send(event, payload) {
  const body = JSON.stringify(payload);

  const signature =
    'sha256=' +
    crypto
      .createHmac('sha256', SECRET)
      .update(body)
      .digest('hex');

  const response = await fetch(`${API}/api/github/webhooks`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-GitHub-Event': event,
      'X-GitHub-Delivery': crypto.randomUUID(),
      'X-Hub-Signature-256': signature,
    },
    body,
  });

  const responseBody = await response.text();

  console.log(
    `  -> ${event}${payload.action ? `:${payload.action}` : ''}  ${response.status}  ${responseBody}`
  );

  if (!response.ok) {
    process.exitCode = 1;
  }
}

const base = {
  repository: REPO,
  installation: { id: Number(INSTALLATION_ID) },
};

const pr = (action, extra = {}) => ({
  ...base,
  action,
  number: PR_NUMBER,
  pull_request: {
    number: PR_NUMBER,
    title: 'DEV-4: Handle GitHub webhooks',
    body: 'Processes pull_request and push events.',
    state: 'open',
    draft: false,
    merged: false,
    merged_at: null,
    html_url: `https://github.com/${REPO.full_name}/pull/${PR_NUMBER}`,
    head: { ref: BRANCH },
    user: { login: 'dev-member' },
    ...extra,
  },
});

const steps = {
  async setup() {
    const org = await prisma.organization.findUnique({
      where: { slug: 'acme' },
    });

    if (!org) {
      throw new Error(
        'Seeded organization "acme" not found. Run: npm run db:seed'
      );
    }

    const project = await prisma.project.findFirst({
      where: {
        organizationId: org.id,
        key: 'DEV',
      },
    });

    await prisma.githubInstallation.upsert({
      where: { installationId: INSTALLATION_ID },
      update: {},
      create: {
        organizationId: org.id,
        installationId: INSTALLATION_ID,
        accountLogin: 'acme-demo',
        accountType: 'Organization',
      },
    });

    await prisma.repository.upsert({
      where: {
        organizationId_githubId: {
          organizationId: org.id,
          githubId: BigInt(REPO.id),
        },
      },
      update: {},
      create: {
        organizationId: org.id,
        githubId: BigInt(REPO.id),
        fullName: REPO.full_name,
        installationId: INSTALLATION_ID,
        projectId: project?.id,
      },
    });

    console.log(
      '  demo installation + repository ready (acme-demo/platform)'
    );
  },

  branch() {
    return send('push', {
      ...base,
      ref: `refs/heads/${BRANCH}`,
      created: true,
      deleted: false,
    });
  },

  open() {
    return send('pull_request', pr('opened'));
  },

  merge() {
    return send(
      'pull_request',
      pr('closed', {
        state: 'closed',
        merged: true,
        merged_at: new Date().toISOString(),
      })
    );
  },

  async reset() {
    const org = await prisma.organization.findUnique({
      where: { slug: 'acme' },
    });

    if (!org) {
      throw new Error(
        'Organization "acme" not found. Run: npm run db:seed'
      );
    }

    const repository = await prisma.repository.findFirst({
      where: {
        organizationId: org.id,
        githubId: BigInt(REPO.id),
      },
    });

    if (repository) {
      await prisma.pullRequest.deleteMany({
        where: { repositoryId: repository.id },
      });
    }

    const project = await prisma.project.findFirst({
      where: {
        organizationId: org.id,
        key: 'DEV',
      },
    });

    if (!project) {
      throw new Error(
        'Project "DEV" not found. Run: npm run db:seed'
      );
    }

    await prisma.issue.updateMany({
      where: {
        organizationId: org.id,
        projectId: project.id,
        number: 4,
      },
      data: {
        status: 'TODO',
        branchName: null,
        completedAt: null,
      },
    });

    console.log('  DEV-4 is back to Todo and the demo PR is removed');
  },
};

(async () => {
  const command = process.argv[2];

  if (!steps[command] && command !== 'all') {
    console.log(
      require('fs')
        .readFileSync(__filename, 'utf8')
        .split('\n')
        .slice(1, 12)
        .join('\n')
        .replace(/^\/\/ ?/gm, '')
    );

    return;
  }

  if (
    command !== 'setup' &&
    command !== 'reset' &&
    !SECRET
  ) {
    console.error(
      'Set GITHUB_WEBHOOK_SECRET in server/.env (any value), restart the server, then retry.'
    );

    process.exitCode = 1;
    return;
  }

  if (command === 'all') {
    for (const name of ['setup', 'branch', 'open', 'merge']) {
      console.log(`\n[${name}]`);

      await steps[name]();

      if (name !== 'merge') {
        await sleep(3000);
      }
    }
  } else {
    await steps[command]();
  }
})()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
