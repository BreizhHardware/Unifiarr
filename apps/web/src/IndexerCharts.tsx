// The charts of Prowlarr's statistics, as bars. The tables give the same figures.
import styles from './IndexerCharts.module.css';
import { translate, type TranslationKey } from './i18n';

type Row = Record<string, string | number>;

interface Bar {
  label: string;
  values: number[];
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const count = (row: Row, key: string) => Number(row[key] ?? 0);

function bars(rows: Row[], name: string, values: (row: Row) => number[]): Bar[] {
  return rows
    .map((row) => ({ label: String(row[name] || translate('other')), values: values(row) }))
    .filter((bar) => sum(bar.values) > 0)
    .sort((a, b) => sum(b.values) - sum(a.values));
}

function Chart(props: {
  title: TranslationKey;
  data: Bar[];
  series?: TranslationKey[];
  format?: (value: number) => string;
}) {
  const { data, series, format = String } = props;
  if (data.length === 0) return null;
  const largest = Math.max(...data.map((bar) => sum(bar.values)));
  return (
    <figure className={styles.chart}>
      <figcaption>{translate(props.title)}</figcaption>
      {series && (
        <ul className={styles.legend}>
          {series.map((name) => (
            <li key={name}>
              <span className={styles.key} />
              {translate(name)}
            </li>
          ))}
        </ul>
      )}
      {data.map((bar) => (
        <div key={bar.label} className={styles.row}>
          <span>{bar.label}</span>
          <span className={styles.track}>
            {bar.values.map(
              (value, index) =>
                value > 0 && (
                  <span
                    key={index}
                    className={styles[`series${index}`]}
                    style={{ width: `${(value / largest) * 100}%` }}
                    title={`${series ? `${translate(series[index]!)}: ` : ''}${format(value)}`}
                  />
                ),
            )}
          </span>
          <span>{bar.values.map(format).join(' / ')}</span>
        </div>
      ))}
    </figure>
  );
}

export function IndexerCharts(props: { indexers: Row[]; userAgents: Row[]; hosts: Row[] }) {
  const indexers = (values: (row: Row) => number[]) => bars(props.indexers, 'indexerName', values);
  const failures = [
    'numberOfFailedQueries',
    'numberOfFailedRssQueries',
    'numberOfFailedAuthQueries',
    'numberOfFailedGrabs',
  ];
  const attempts = [
    'numberOfQueries',
    'numberOfRssQueries',
    'numberOfAuthQueries',
    'numberOfGrabs',
  ];
  const total = (row: Row, keys: string[]) => sum(keys.map((key) => count(row, key)));
  return (
    <div className={styles.charts}>
      <Chart
        title="chartResponse"
        series={['seriesQueries', 'seriesGrabs']}
        data={indexers((row) => [
          count(row, 'averageResponseTime'),
          count(row, 'averageGrabResponseTime'),
        ])}
      />
      <Chart
        title="chartFailures"
        format={(value) => `${Math.round(value * 1000) / 10} %`}
        data={indexers((row) => [total(row, failures) / (total(row, attempts) || 1)])}
      />
      <Chart
        title="chartQueries"
        series={['seriesSearch', 'seriesRss', 'seriesAuth']}
        data={indexers((row) => attempts.slice(0, 3).map((key) => count(row, key)))}
      />
      <Chart
        title="chartGrabs"
        data={indexers((row) => [count(row, 'numberOfGrabs') - count(row, 'numberOfFailedGrabs')])}
      />
      {(
        [
          ['chartAgentQueries', props.userAgents, 'userAgent', 'numberOfQueries'],
          ['chartAgentGrabs', props.userAgents, 'userAgent', 'numberOfGrabs'],
          ['chartHostQueries', props.hosts, 'host', 'numberOfQueries'],
          ['chartHostGrabs', props.hosts, 'host', 'numberOfGrabs'],
        ] as const
      ).map(([title, rows, name, key]) => (
        <Chart key={title} title={title} data={bars(rows, name, (row) => [count(row, key)])} />
      ))}
    </div>
  );
}
