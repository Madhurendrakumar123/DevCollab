-- Tenant integrity + missing indexes. Additive; no column or table is dropped or renamed.

-- ---------------------------------------------------------------------------
-- Data repair (no-op on a fresh database). Makes the new constraints safe to add
-- on databases that already contain rows from the baseline schema.
-- ---------------------------------------------------------------------------

-- The project is authoritative for the tenant of an issue.
UPDATE "Issue" i
SET "organizationId" = p."organizationId"
FROM "Project" p
WHERE p."id" = i."projectId" AND i."organizationId" <> p."organizationId";

-- Repositories pointing at an installation that does not exist become "unlinked".
UPDATE "Repository"
SET "installationId" = NULL
WHERE "installationId" IS NOT NULL
  AND "installationId" NOT IN (SELECT "installationId" FROM "GithubInstallation");

-- Installer user that no longer exists.
UPDATE "GithubInstallation"
SET "installedById" = NULL
WHERE "installedById" IS NOT NULL
  AND "installedById" NOT IN (SELECT "id" FROM "User");

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

-- DropIndex (replaced by a composite that also serves "oldest unprocessed first")
DROP INDEX "OutboxEvent_processedAt_idx";

-- CreateIndex
CREATE INDEX "OutboxEvent_processedAt_createdAt_idx" ON "OutboxEvent"("processedAt", "createdAt");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE INDEX "AuthToken_expiresAt_idx" ON "AuthToken"("expiresAt");

-- CreateIndex
CREATE INDEX "ProjectMember_membershipId_idx" ON "ProjectMember"("membershipId");

-- CreateIndex
CREATE INDEX "Issue_reporterId_idx" ON "Issue"("reporterId");

-- CreateIndex
CREATE INDEX "IssueLabel_labelId_idx" ON "IssueLabel"("labelId");

-- CreateIndex
CREATE INDEX "Comment_authorId_idx" ON "Comment"("authorId");

-- CreateIndex
CREATE INDEX "Repository_projectId_idx" ON "Repository"("projectId");

-- CreateIndex
CREATE INDEX "GithubInstallation_installedById_idx" ON "GithubInstallation"("installedById");

-- CreateIndex
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Activity_actorId_idx" ON "Activity"("actorId");

-- ---------------------------------------------------------------------------
-- Foreign keys
-- ---------------------------------------------------------------------------

-- AddForeignKey
ALTER TABLE "Issue" ADD CONSTRAINT "Issue_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Repository" ADD CONSTRAINT "Repository_installationId_fkey" FOREIGN KEY ("installationId") REFERENCES "GithubInstallation"("installationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "GithubInstallation" ADD CONSTRAINT "GithubInstallation_installedById_fkey" FOREIGN KEY ("installedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
