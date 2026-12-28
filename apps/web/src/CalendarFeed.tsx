// The link that shows the calendar of every instance in another application.
import { useState } from 'react';

import { useActions } from './actions';
import { request } from './api';
import forms from './DetailsPage.module.css';
import { translate } from './i18n';
import { Modal } from './Modal';
import { useApi } from './useApi';

const path = 'calendar-feed';

function FeedLink() {
  const feed = useApi<{ enabled: boolean }>(path);
  const [token, setToken] = useState('');
  const [unmonitored, setUnmonitored] = useState(false);
  const [allDay, setAllDay] = useState(false);
  const { run, message } = useActions();

  if (feed.failed) return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  if (!feed.data) return <p>{translate('loading')}</p>;
  const { enabled } = feed.data;

  const create = () => {
    if (enabled && !window.confirm(translate('confirmReplaceFeed'))) return;
    void run(async () => {
      const created = await request<{ token: string }>(path, undefined, 'POST');
      setToken(created.token);
      await feed.reload();
    });
  };
  const disable = () => {
    if (!window.confirm(translate('confirmDisableFeed'))) return;
    void run(async () => {
      await request(path, undefined, 'DELETE');
      setToken('');
      await feed.reload();
    });
  };
  const query = new URLSearchParams({
    token,
    ...(unmonitored && { unmonitored: 'true' }),
    ...(allDay && { asAllDay: 'true' }),
  });

  return (
    <>
      <p>{translate('feedExplanation')}</p>
      <p>{translate(enabled ? 'feedEnabled' : 'feedDisabled')}</p>
      {token && (
        <>
          <label>
            <input
              type="checkbox"
              checked={unmonitored}
              onChange={(event) => setUnmonitored(event.target.checked)}
            />{' '}
            {translate('showUnmonitored')}
          </label>{' '}
          <label>
            <input
              type="checkbox"
              checked={allDay}
              onChange={(event) => setAllDay(event.target.checked)}
            />{' '}
            {translate('feedAllDay')}
          </label>
          <p>
            <label>
              {translate('feedLink')}{' '}
              <input
                readOnly
                size={60}
                value={`${window.location.origin}/feed/calendar.ics?${query}`}
                onFocus={(event) => event.target.select()}
              />
            </label>
          </p>
          <p>⚠ {translate('feedShownOnce')}</p>
        </>
      )}
      <p className={forms.actions}>
        <button type="button" onClick={create}>
          {translate(enabled ? 'feedReplace' : 'feedCreate')}
        </button>
        {enabled && (
          <button type="button" onClick={disable}>
            {translate('feedDisable')}
          </button>
        )}
      </p>
      {message}
    </>
  );
}

export function CalendarFeed() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        {translate('calendarFeed')}
      </button>
      {open && (
        <Modal wide title={translate('calendarFeed')} onClose={() => setOpen(false)}>
          <FeedLink />
        </Modal>
      )}
    </>
  );
}
