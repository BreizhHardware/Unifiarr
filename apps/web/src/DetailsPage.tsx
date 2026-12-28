// What the pages of a series and of a movie share.
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';

import { apiBase, posterUrl, type Image } from './details';
import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import { PageContent } from './PageContent';
import type { Health } from './useHealth';

interface RouteProps {
  instances: Health[] | undefined;
  children: (base: string, instance: Health, id: string) => ReactNode;
}

// Waits for the instance of the address to be known before showing its title.
export function DetailsRoute({ instances, children }: RouteProps) {
  const { instanceId, id } = useParams() as { instanceId: string; id: string };
  const instance = instances?.find((candidate) => candidate.id === instanceId);
  const base = apiBase(instance);
  if (instance && base)
    return <div key={`${instanceId}/${id}`}>{children(base, instance, id)}</div>;
  return (
    <PageContent title={translate('details')}>
      <p>{translate(instances ? 'titleUnavailable' : 'loading')}</p>
    </PageContent>
  );
}

interface Summary {
  title: string;
  year: number;
  overview?: string;
  path?: string;
  images?: Image[];
}

interface PageProps {
  instance: Health;
  summary: Summary | undefined;
  failed: boolean;
  facts: (string | false | undefined)[];
  actions: ReactNode;
  children: ReactNode;
}

export function DetailsPage({ instance, summary, failed, facts, actions, children }: PageProps) {
  const poster = posterUrl(instance.id, summary?.images);
  return (
    <PageContent
      title={summary?.title ?? translate('details')}
      actions={
        <>
          {summary && actions}
          <Link to="/library">{translate('backToLibrary')}</Link>
        </>
      }
    >
      {failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!summary && !failed && <p>{translate('loading')}</p>}
      {summary && (
        <>
          <div className={styles.summary}>
            {poster && <img className={styles.poster} src={`/api/${poster}`} alt="" />}
            <div>
              <p>{[instance.name, summary.year, ...facts].filter(Boolean).join(' · ')}</p>
              <p>{summary.overview}</p>
              <p className={styles.path}>{summary.path}</p>
            </div>
          </div>
          {children}
        </>
      )}
    </PageContent>
  );
}
