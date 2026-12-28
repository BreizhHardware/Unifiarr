// What Prowlarr tells about its indexers.
import { ApiError } from './api';

export interface Field {
  name: string;
  label?: string;
  type: string;
  value?: unknown;
  advanced?: boolean;
  helpText?: string;
  selectOptions?: { value: number | string; name: string }[];
}

export interface Category {
  id: number;
  name: string;
  subCategories?: Category[];
}

export interface Indexer {
  id: number;
  name: string;
  enable: boolean;
  protocol: string;
  privacy: string;
  priority: number;
  appProfileId: number;
  tags: number[];
  redirect: boolean;
  supportsRedirect?: boolean;
  implementationName?: string;
  description?: string;
  language?: string;
  indexerUrls?: string[];
  fields: Field[];
  presets?: Indexer[];
  capabilities?: {
    categories?: Category[];
    supportsRawSearch?: boolean;
    searchParams?: string[];
    tvSearchParams?: string[];
    movieSearchParams?: string[];
  };
}

export interface Named {
  id: number;
  name?: string;
  label?: string;
}

export interface HistoryEntry {
  id: number;
  indexerId: number;
  date: string;
  eventType: string;
  successful: boolean;
  data: Record<string, string>;
}

// The placeholder of a secret.
export const masked = '********';

// A copy starts without the secrets: they belong to the original.
export function clone(indexer: Indexer, name: string): Indexer {
  return {
    ...indexer,
    id: 0,
    name,
    fields: indexer.fields.map((field) =>
      field.value === masked ? { ...field, value: '' } : field,
    ),
  };
}

// The explanations of a refused indexer, when the instance gives some.
export function reasons(error: unknown): string[] {
  const body = error instanceof ApiError ? error.body : undefined;
  return Array.isArray(body)
    ? body.map((failure: { errorMessage: string }) => failure.errorMessage)
    : [];
}
