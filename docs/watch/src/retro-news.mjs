import {loadXumoGuide, resolveXumo} from './xumo.mjs';

export const NEWS_CHANNEL = 'ref-ia-retro-newswire';
export const NEWS_TITLE = 'BBC News';
export const NEWS_SOURCE = 'https://play.xumo.com/networks/bbc-news/99951298';
const NEWS_ITEM = {id: NEWS_CHANNEL, mode: 'xumo-live', sourceId: '99951298', provider: 'xumo', title: NEWS_TITLE};

export function useSheepBoxNews(catalog) {
  catalog.channels = catalog.channels.map(channel => channel.id === NEWS_CHANNEL ? {
    ...channel, kind: 'news', programs: [],
    source: {label: 'BBC News on Xumo Play', url: NEWS_SOURCE},
  } : channel);
  return catalog;
}

export async function loadNewsGuide(signal, start = Date.now()) {
  const [row] = await loadXumoGuide([NEWS_ITEM], {signal, start, end: start + 43200000, onlyRequested: true});
  return row?.programmes ?? [];
}

export async function playLiveNews(player, {signal, surface, onMuted}) {
  const offer = await resolveXumo(NEWS_ITEM, {signal});
  signal.throwIfAborted();
  await player.open(offer, {controls: false, title: NEWS_TITLE});
  signal.throwIfAborted();
  const video = player.video;
  try {
    await video.play();
  } catch (error) {
    signal.throwIfAborted();
    if (error.name !== 'NotAllowedError') throw error;
    video.muted = true;
    await video.play();
    signal.throwIfAborted();
    onMuted(true);
    // A fresh tab may allow only muted autoplay. Use the next real interaction
    // with the channel's viewing surface to restore audio without a Play overlay.
    const enableSound = event => {
      if (!event.isTrusted || (event.type === 'keydown' && !['Enter', ' '].includes(event.key))) return;
      video.muted = false;
      surface.removeEventListener('click', enableSound);
      surface.removeEventListener('keydown', enableSound);
      onMuted(false);
    };
    surface.addEventListener('click', enableSound, {signal});
    surface.addEventListener('keydown', enableSound, {signal});
  }
}
