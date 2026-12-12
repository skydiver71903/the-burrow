import { expect, test } from 'bun:test';
import { albumItemsFrom, icloudAlbumKey } from '../server/modules/pensieve/icloud.ts';

const ID = (n: number) => `0000000${n}-aaaa-4bbb-8ccc-dddddddddddd`.toUpperCase();
const res = (name: string) => ({ value: { downloadURL: `https://cvws.icloud-content.com/S/${name}/\${f}?o=x` } });
const master = (name: string, type: string, extra: Record<string, unknown> = {}) => ({
  recordName: name, recordType: 'CPLMaster',
  fields: { itemType: { value: type }, resJPEGThumbRes: res(`${name}-t`), resJPEGMedRes: res(`${name}-m`), resJPEGMedWidth: { value: 1536 }, resJPEGMedHeight: { value: 2048 }, ...extra },
});
const asset = (n: number, m: string, extra: Record<string, unknown> = {}) => ({
  recordName: ID(n), recordType: 'CPLAsset',
  fields: { masterRef: { value: { recordName: m } }, assetDate: { value: 1_700_000_000_000 + n }, ...extra },
});

test('album records become photos: videos and hidden photos left out, edits win', () => {
  const items = albumItemsFrom([
    master('M1', 'public.jpeg'), master('M2', 'public.heic'), master('M3', 'com.apple.quicktime-movie'), master('M4', 'public.png'),
    asset(1, 'M1'),
    asset(2, 'M2', { resJPEGMedRes: res('E2-m'), resJPEGThumbRes: res('E2-t') }),
    asset(3, 'M3'),
    asset(4, 'M4', { isHidden: { value: 1 } }),
    asset(5, 'missing'),
  ]);
  expect(items.map((i) => i.id)).toEqual([ID(1).toLowerCase(), ID(2).toLowerCase()]);
  expect(items[0]!.medium).toBe('https://cvws.icloud-content.com/S/M1-m/public.jpeg?o=x');
  expect(items[1]!.medium).toContain('E2-m');
  expect(items[1]!.thumb).toContain('E2-t');
  expect(items[0]!.takenAt).toBe(1_700_000_000_001);
});

test('the album key comes from the shared link or the bare key', () => {
  const was = process.env.BURROW_ICLOUD_ALBUM;
  process.env.BURROW_ICLOUD_ALBUM = 'https://www.icloud.com/sharedalbum/nope';
  expect(icloudAlbumKey()).toBeNull();
  process.env.BURROW_ICLOUD_ALBUM = 'https://photos.icloud.com/shared/album/AbCdEfGhIjKlMn';
  expect(icloudAlbumKey()).toBe('AbCdEfGhIjKlMn');
  process.env.BURROW_ICLOUD_ALBUM = 'AbCdEfGhIjKlMn';
  expect(icloudAlbumKey()).toBe('AbCdEfGhIjKlMn');
  if (was === undefined) delete process.env.BURROW_ICLOUD_ALBUM; else process.env.BURROW_ICLOUD_ALBUM = was;
});
