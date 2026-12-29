// The first steps of a new installation: say what Unifiarr is, connect the
// servers, then point to what comes next.
import { useState } from 'react';
import { Link } from 'react-router';

import { translate, type TranslationKey } from './i18n';
import { Icon, type IconName } from './Icon';
import { Logo } from './Logo';
import styles from './Onboarding.module.css';
import { Editor, type Connection } from './ServersPage';
import { useApi } from './useApi';

// Whether the user chose to do without the assistant in this browser.
const dismissed = 'onboardingDone';
export const onboardingDone = () => window.localStorage.getItem(dismissed) !== null;

const servers: [Connection['type'], string, TranslationKey][] = [
  ['sonarr', 'Sonarr', 'welcomeSonarr'],
  ['radarr', 'Radarr', 'welcomeRadarr'],
  ['prowlarr', 'Prowlarr', 'welcomeProwlarr'],
  ['bazarr', 'Bazarr', 'welcomeBazarr'],
  ['jellyfin', 'Jellyfin', 'welcomeJellyfin'],
  ['seerr', 'Seerr', 'welcomeSeerr'],
];

const next: [string, IconName, TranslationKey, TranslationKey][] = [
  ['/library', 'library', 'navLibrary', 'welcomeLibrary'],
  ['/cleanup', 'cleanup', 'navCleanup', 'welcomeCleanup'],
  ['/settings/mcp', 'system', 'mcp', 'welcomeMcp'],
];

const steps: TranslationKey[] = ['welcomeStepStart', 'welcomeStepServers', 'welcomeStepReady'];

export function Onboarding({ onChange }: { onChange: () => void }) {
  const [step, setStep] = useState(0);
  const { data, failed, reload } = useApi<{ connections: Connection[] }>('connections');
  const [adding, setAdding] = useState<Connection['type']>();
  const connections = data?.connections ?? [];
  const finish = () => window.localStorage.setItem(dismissed, 'true');

  return (
    <div className={styles.screen}>
      <ol className={styles.steps}>
        {steps.map((name, index) => (
          <li key={name} aria-current={index === step ? 'step' : undefined}>
            <span>{index < step ? '✓' : index + 1}</span>
            {translate(name)}
          </li>
        ))}
      </ol>
      <div className={styles.panel} key={step}>
        {step === 0 && (
          <div className={styles.hero}>
            <Logo size={96} />
            <h1>{translate('welcomeTitle')}</h1>
            <p>{translate('welcomeText')}</p>
            <button type="button" className={styles.primary} onClick={() => setStep(1)}>
              {translate('welcomeStart')}
            </button>
          </div>
        )}
        {step === 1 && (
          <>
            <h1>{translate('welcomeServers')}</h1>
            <p>{translate('welcomeServersText')}</p>
            {failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
            <ul className={styles.cards}>
              {servers.map(([type, name, help]) => {
                const added = connections.filter((connection) => connection.type === type);
                return (
                  <li key={type} data-added={added.length > 0}>
                    <h2>{name}</h2>
                    <p>{translate(help)}</p>
                    {added.map((connection) => (
                      <p key={connection.id} className={styles.added}>
                        ✓ {connection.name}
                      </p>
                    ))}
                    <button type="button" onClick={() => setAdding(type)}>
                      {translate('welcomeAdd', { name })}
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className={styles.actions}>
              <button type="button" onClick={() => setStep(0)}>
                {translate('welcomeBack')}
              </button>
              <button type="button" className={styles.primary} onClick={() => setStep(2)}>
                {translate(connections.length > 0 ? 'welcomeContinue' : 'welcomeLater')}
              </button>
            </div>
          </>
        )}
        {step === 2 && (
          <>
            <h1>{translate('welcomeReady')}</h1>
            <p>{translate('welcomeReadyText')}</p>
            <ul className={styles.cards}>
              {next.map(([path, icon, title, help]) => (
                <li key={path}>
                  <Icon name={icon} />
                  <h2>
                    <Link to={path} onClick={finish}>
                      {translate(title)}
                    </Link>
                  </h2>
                  <p>{translate(help)}</p>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <Link className={styles.skip} to="/settings/servers" onClick={finish}>
        {translate('welcomeSkip')}
      </Link>
      {adding && (
        <Editor
          type={adding}
          connections={connections}
          onClose={() => setAdding(undefined)}
          onSaved={() => {
            setAdding(undefined);
            void reload();
            onChange();
          }}
        />
      )}
    </div>
  );
}
