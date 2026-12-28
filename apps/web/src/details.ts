import type { Health } from './useHealth';

export interface Image {
  coverType: string;
  url: string;
}

// The poster through this server, from the address an instance gives.
export function posterUrl(instanceId: string, images: Image[] | undefined): string | undefined {
  const url = images?.find((image) => image.coverType === 'poster')?.url;
  const file = url?.split(/\/mediacover\//i)[1]?.replace('/poster.', '/poster-500.');
  return file && `instances/${instanceId}/api/v3/mediacover/${file}`;
}

// The address of the API of an instance, once its version is known.
export function apiBase(instance: Health | undefined): string | undefined {
  return instance?.apiVersion && `instances/${instance.id}/api/${instance.apiVersion}`;
}
