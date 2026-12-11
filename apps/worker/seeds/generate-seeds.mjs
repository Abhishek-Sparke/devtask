#!/usr/bin/env node
// Builds development-only seed SQL. Never run this against a production database.
// Demo accounts use the passwords printed below and exist only on local D1.
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ITERATIONS = 100_000;

function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = pbkdf2Sync(password, salt, ITERATIONS, 32, "sha256");
  return `pbkdf2_sha256$${ITERATIONS}$${salt.toString("hex")}$${hash.toString("hex")}`;
}

const users = [
  { id: "usr_seed_ada", email: "ada@devtrack.local", username: "ada", name: "Ada Lovelace", password: "devpassword1" },
  { id: "usr_seed_grace", email: "grace@devtrack.local", username: "grace", name: "Grace Hopper", password: "devpassword2" },
];

const statements = ["-- Development seed data. Do not load into production."];
statements.push("DELETE FROM repository_members;");
statements.push("DELETE FROM repositories;");
statements.push("DELETE FROM user_preferences;");
statements.push("DELETE FROM users WHERE id LIKE 'usr_seed_%';");

for (const user of users) {
  const hash = hashPassword(user.password);
  statements.push(
    `INSERT INTO users (id, email, username, name, bio, location, password_hash, email_verified)
     VALUES ('${user.id}', '${user.email}', '${user.username}', '${user.name}',
             '${user.username === "ada" ? "First programmer. Writes notes in the margins." : "Compiler builder. Debugging since 1947."}',
             '${user.username === "ada" ? "London, UK" : "Arlington, USA"}',
             '${hash}', 1);`
  );
  statements.push(
    `INSERT INTO user_preferences (user_id, theme, email_notifications, notification_digest)
     VALUES ('${user.id}', 'dark', 1, 'daily');`
  );
}

statements.push(
  `INSERT INTO organizations (id, name, slug, description, created_by)
   VALUES ('org_seed_analytical', 'Analytical Engine Guild', 'analytical-engine',
           'Seed organization for local development.', 'usr_seed_ada');`
);
statements.push(
  `INSERT INTO organization_members (organization_id, user_id, role)
   VALUES ('org_seed_analytical', 'usr_seed_ada', 'owner'), ('org_seed_analytical', 'usr_seed_grace', 'developer');`
);
statements.push(
  `INSERT INTO repositories (id, name, slug, description, visibility, default_branch, owner_user_id)
   VALUES ('repo_seed_notes', 'notes', 'notes', 'Seed repository for the code browser.', 'public', 'main', 'usr_seed_ada');`
);
statements.push(
  `INSERT INTO repository_members (repository_id, user_id, role)
   VALUES ('repo_seed_notes', 'usr_seed_ada', 'owner'), ('repo_seed_notes', 'usr_seed_grace', 'developer');`
);
statements.push(
  `INSERT INTO audit_logs (id, actor_user_id, action, target_type, target_id)
   VALUES ('audit_seed_1', 'usr_seed_ada', 'user.registered', 'user', 'usr_seed_ada');`
);

const outputPath = join(dirname(fileURLToPath(import.meta.url)), "dev.seed.sql");
writeFileSync(outputPath, `${statements.join("\n")}\n`);

console.log(`Wrote ${outputPath}`);
for (const user of users) {
  console.log(`  ${user.email} / ${user.password}`);
}
