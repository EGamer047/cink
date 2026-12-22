import {describe, expect, it} from "vitest";
import {backupCredentialsValid, isLegacyBackup, promptForBackupAction, recoveryDownloadName} from "./backupFormat";

describe("backup restore credentials", () => {
 it("uses the original password for encrypted archives", () => {
  expect(isLegacyBackup("backup.cink")).toBe(false);
  expect(backupCredentialsValid("backup.cink", "", "key")).toBe(false);
  expect(backupCredentialsValid("backup.cink", "password", "")).toBe(true);
 });
 it("uses the original key for legacy SQLite backups", () => {
  expect(isLegacyBackup("backup.SQLITE3")).toBe(true);
  expect(backupCredentialsValid("backup.db", "password", "")).toBe(false);
  expect(backupCredentialsValid("backup.sqlite", "", "key")).toBe(true);
 });
 it("respects critical verification for create and download actions", () => {
  for(const action of ["Create recovery archive","Download recovery archive","Download database only"]) {
   expect(promptForBackupAction(action,false)).toBe(false);
   expect(promptForBackupAction(action,true)).toBe(true);
  }
  expect(promptForBackupAction("Restore database backup",false)).toBe(true);
 });
 it("downloads converted legacy archives with the encrypted filename", () => {
  expect(recoveryDownloadName("old.zip",null)).toBe("old.cink");
  expect(recoveryDownloadName("old.zip",'attachment; filename="new.cink"')).toBe("new.cink");
  expect(recoveryDownloadName("old.zip",'attachment; filename="../new.cink"')).toBe("new.cink");
 });
});
