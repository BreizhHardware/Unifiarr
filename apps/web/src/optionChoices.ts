// Generated from the OpenAPI files of the applications: the values each
// setting can take. Naming styles come from the frontend of Sonarr.
export const choices: Record<string, (string | number)[]> = {
  authenticationMethod: ['none', 'basic', 'forms', 'external', 'oidc'],
  authenticationRequired: ['enabled', 'disabledForLocalAddresses', 'disabledForLocalhost'],
  updateMechanism: ['builtIn', 'script', 'external', 'apt', 'docker'],
  proxyType: ['http', 'socks4', 'socks5'],
  certificateValidation: ['enabled', 'disabledForLocalAddresses', 'disabled'],
  listSyncLevel: ['disabled', 'logOnly', 'keepAndUnmonitor', 'keepAndTag'],
  downloadPropersAndRepacks: ['preferAndUpgrade', 'doNotUpgrade', 'doNotPrefer'],
  fileDate: ['none', 'localAirDate', 'utcAirDate', 'cinemas', 'release'],
  rescanAfterRefresh: ['always', 'afterManual', 'never'],
  episodeTitleRequired: ['always', 'bulkSeasonReleases', 'never'],
  seasonPackUpgrade: ['all', 'threshold', 'any'],
  certificationCountry: [
    'au',
    'br',
    'ca',
    'fr',
    'de',
    'gb',
    'in',
    'ie',
    'it',
    'nz',
    'ro',
    'es',
    'us',
  ],
  colonReplacementFormat: ['delete', 'dash', 'spaceDash', 'spaceDashSpace', 'smart'],
  movieRuntimeFormat: ['hoursMinutes', 'minutes'],
  multiEpisodeStyle: [0, 1, 2, 3, 4, 5],
};

// Values shown by name rather than by what the application stores.
export const named: Record<string, string[]> = {
  multiEpisodeStyle: ['Extend', 'Duplicate', 'Repeat', 'Scene', 'Range', 'Prefixed Range'],
  sonarrColon: [
    'Delete',
    'Replace with dash',
    'Replace with space dash',
    'Replace with space dash space',
    'Smart replace',
    'Custom',
  ],
};
