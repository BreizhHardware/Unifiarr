// The events of the Prowlarr history, in the order of their numbers from one.
import { translate, type TranslationKey } from './i18n';

export const prowlarrEvents: [string, TranslationKey][] = [
  ['releaseGrabbed', 'eventGrabbed'],
  ['indexerQuery', 'eventQuery'],
  ['indexerRss', 'eventRss'],
  ['indexerAuth', 'eventAuth'],
  ['indexerInfo', 'eventInfo'],
];

export const eventName = (type: string) =>
  translate(prowlarrEvents.find(([name]) => name === type)?.[1] ?? 'eventUnknown');
