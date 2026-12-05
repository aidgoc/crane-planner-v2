export interface LicenseVerdict {
    readonly allowed: boolean;
    readonly reason: string;
}

export interface LicenseFailure {
    readonly name: string;
    readonly version: string;
    readonly reason: string;
    readonly path: string;
}

export interface LicenseCheckReport {
    readonly checkedCount: number;
    readonly failures: readonly LicenseFailure[];
}

export function isLicenseAllowed(rawLicense: unknown): LicenseVerdict;
export function checkInstalledLicenses(rootDir: string): LicenseCheckReport;
