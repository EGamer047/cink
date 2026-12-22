export function isLegacyBackup(name: string) {
 return /\.(sqlite3?|db)$/i.test(name);
}

export function backupCredentialsValid(name: string, password: string, key: string) {
 return isLegacyBackup(name) ? !!key : !!password;
}

export function promptForBackupAction(title: string, critical: boolean) {
 return critical || !["Download recovery archive","Create recovery archive","Download database only"].includes(title);
}

export function recoveryDownloadName(name: string, disposition: string | null) {
 const supplied=disposition?.match(/filename="?([^";]+)"?/i)?.[1];
 const candidate=supplied||name;
 const safe=candidate.split(/[\\/]/).pop()||"cink-recovery.cink";
 return safe.replace(/\.zip$/i,".cink");
}
