// GitHub App installation flow: signed state (CSRF + org binding) and proof of installation ownership.
const env = require('../../config/env');
const gh = require('../../infrastructure/github/githubClient');
const AppError = require('../../shared/errors/AppError');
const logger = require('../../config/logger');
const { signState, verifyState, consumeState } = require('./github.state'); // signed, single-use install state

function installUrl({ orgId, userId }) {
  if (!gh.isConfigured()) throw AppError.badRequest('GitHub App is not configured on the server (see docs/github-integration.md)');
  return `https://github.com/apps/${env.GITHUB_APP_SLUG}/installations/new?state=${encodeURIComponent(signState({ orgId, userId }))}`;
}

// The setup redirect carries installation_id in the URL, which anyone can edit. Without this check, an admin of
// org A could attach someone else's installation. With the app's OAuth credentials, GitHub tells us which
// installations the *person completing the flow* can actually access.
async function assertUserOwnsInstallation(code, installationId) {
  if (!gh.isOAuthConfigured()) {
    if (env.NODE_ENV === 'production') throw AppError.forbidden('GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET must be set in production');
    logger.warn('GitHub OAuth credentials not set: skipping installation ownership check (development only)');
    return;
  }
  if (!code) throw AppError.forbidden('Missing GitHub authorization code. Enable "Request user authorization (OAuth) during installation" on the GitHub App.');
  const userToken = await gh.exchangeOAuthCode(code);
  const ids = await gh.listUserInstallationIds(userToken);
  if (!ids.includes(String(installationId))) throw AppError.forbidden('You do not have access to this GitHub installation');
}

// A suspended installation cannot mint tokens, so connecting it would only produce a broken integration.
const isSuspended = (installation) => Boolean(installation?.suspended_at);

module.exports = { installUrl, signState, verifyState, consumeState, assertUserOwnsInstallation, isSuspended, isConfigured: gh.isConfigured };
