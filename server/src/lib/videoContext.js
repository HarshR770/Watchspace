const crypto = require('crypto');

function getVideoContextKey(mediaMode, youtubeVideoId, videoAssetUrl) {
  if (mediaMode === 'youtube' && /^[A-Za-z0-9_-]{11}$/.test(youtubeVideoId || '')) {
    return `youtube:${youtubeVideoId}`;
  }

  if (mediaMode === 'file' && videoAssetUrl) {
    const assetFingerprint = crypto.createHash('sha256').update(videoAssetUrl).digest('hex');
    return `file:${assetFingerprint}`;
  }

  return '';
}

module.exports = { getVideoContextKey };
