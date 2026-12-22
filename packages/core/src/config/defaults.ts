import { CONFIG_SCHEMA_VERSION, type Config, type SourceRule } from './schema.ts';

export const TEAMS_SOURCE_ID = 'teams';

export const TEAMS_HOSTS: readonly string[] = [
  'teams.microsoft.com',
  '*.teams.microsoft.com',
  'teams.cloud.microsoft',
  '*.teams.cloud.microsoft',
  'teams.live.com',
];

/** Microsoft account and Entra ID sign-in pages, which must stay with the signed-in session. */
export const MICROSOFT_SIGN_IN_HOSTS: readonly string[] = [
  'login.microsoftonline.com',
  'login.microsoft.com',
  'login.live.com',
  'login.windows.net',
  'account.live.com',
  'account.microsoft.com',
];

/** Static content served for Teams itself. */
export const TEAMS_CONTENT_HOSTS: readonly string[] = ['*.teams.cdn.office.net'];

/** SharePoint and OneDrive file hosts, governed by the `fileLinks` setting. */
export const FILE_LINK_HOSTS: readonly string[] = [
  '*.sharepoint.com',
  '*.sharepoint-df.com',
  'onedrive.live.com',
  '1drv.ms',
];

export function createTeamsSource(): SourceRule {
  return {
    id: TEAMS_SOURCE_ID,
    name: 'Microsoft Teams',
    enabled: true,
    builtIn: true,
    matchHosts: [...TEAMS_HOSTS],
    internalHosts: [...TEAMS_HOSTS, ...MICROSOFT_SIGN_IN_HOSTS, ...TEAMS_CONTENT_HOSTS],
  };
}

export function createDefaultConfig(): Config {
  return {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    enabled: true,
    sources: [createTeamsSource()],
    globalExceptions: [],
    fileLinks: 'default-browser',
    debugLogging: false,
  };
}
