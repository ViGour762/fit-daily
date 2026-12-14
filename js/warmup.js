/*!
 * warmup.js — 练前动态热身 3D 解剖循环动图库（SmartWorkout 3D 视频 + 封面图 + 远端兜底）
 *
 * 约定：
 *   - 优先播放本地离线资源 img/warmup/<key>.mp4（带 poster 封面），异常时兜底远端 CDN
 *   - 严格 ES5 IIFE，无外部依赖
 */
(function (root) {
  'use strict';

  var FP = (root.FP = root.FP || {});

  var REMOTE_VIDEOS = {
    arm_circles: '1271bd6d-3db2-4209-8106-a49f5639af68.mp4',
    band_pull_apart: '0794ef58-aeb1-4ebc-8278-c5cd0b94ec75.mp4',
    bodyweight_squat_warmup: '953b31d7-d930-4408-926b-45090c41250a.mp4',
    calf_ankle_rock: '6d793b62-112e-4371-9471-0f98db8a0e06.mp4',
    cat_cow: 'c6f8e551-5517-4bfb-81f8-63b53cc072eb.mp4',
    chest_opener: '0edd8e70-9491-4019-b263-f7a5a14f6b96.mp4',
    dead_bug_warmup: '644f8c6e-2c8c-44d6-b3fd-49be9ef13641.mp4',
    elbow_wrist_flow: '4e604390-7c85-46da-9685-230971ad904f.mp4',
    glute_bridge_warmup: 'f803258f-20c1-4aa2-aee4-f9e1a68fe469.mp4',
    leg_swings: '6a8ed0fc-fc81-4b8e-b311-8fa64a17786b.mp4',
    scapular_pushup: '832436df-9b3d-4873-9d1f-b399f2ff003f.mp4',
    thoracic_rotation: '48716f3a-8128-4554-a380-64645efc26ff.mp4',
    triceps_swing: '7b1d0db3-9a6f-4602-826f-752475f3e91b.mp4',
    wall_slide: '95e65845-1451-4d21-a5d9-fa8b20996ad0.mp4',
    worlds_greatest_stretch: 'a9fe5358-5acd-41be-888f-08c2d4787f8c.mp4'
  };

  var REMOTE_POSTERS = {
    arm_circles: 'c02ffd13-86ad-49fc-9268-c3e924f93702',
    band_pull_apart: '129190ec-0aa7-4101-af5c-df35c5cc6947',
    bodyweight_squat_warmup: 'f36a9312-e887-4e53-a311-5cc0cc1d7448',
    calf_ankle_rock: '8aeb9f93-4238-472b-8792-95e545fc728f',
    cat_cow: 'd1a572be-1b22-4dc7-b26a-a16f67c9c8fa',
    chest_opener: '510aa9ad-2b5f-4f1e-ac4a-f25dfa268c49',
    dead_bug_warmup: '0ded21a4-8ba4-4da7-b14c-9ff5f1c5d8fe',
    elbow_wrist_flow: '5a926cee-23c3-4470-9813-010bf03ea3d1',
    glute_bridge_warmup: '7f93dffa-ff73-45db-8a11-5e0f6fb34f64',
    leg_swings: 'c5f9e121-7d6b-44fa-bcbd-b2ddbcd50f4c',
    scapular_pushup: '6719d837-b353-4c0d-b843-543ee90af5ad',
    thoracic_rotation: '1d24fa6d-504d-4bca-af63-c888f5401782',
    triceps_swing: 'bec9b18d-a375-4ef6-8a2b-8c504a98467f',
    wall_slide: '2a58fb04-543e-4871-93c9-60aabc6bb6c8',
    worlds_greatest_stretch: '1ae25a4d-f32c-4f0f-ba2e-75b5855e613b'
  };

  function attrEsc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function keys() {
    return Object.keys(REMOTE_VIDEOS);
  }

  function hasKey(key) {
    return !!(key && Object.prototype.hasOwnProperty.call(REMOTE_VIDEOS, key));
  }

  function getMedia(key) {
    if (!hasKey(key)) return null;
    return {
      key: key,
      video: 'img/warmup/' + key + '.mp4',
      poster: 'img/warmup/' + key + '.png',
      remoteVideo: 'https://api.smartworkout.app/asset/video/' + REMOTE_VIDEOS[key],
      remotePoster: 'https://api.smartworkout.app/asset/image/' + REMOTE_POSTERS[key]
    };
  }

  function fallbackImgHtml(altLabel) {
    var label = String(altLabel || '动态热身')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270" viewBox="0 0 480 270">' +
      '<rect width="480" height="270" rx="16" fill="#26282c"/>' +
      '<text x="240" y="138" text-anchor="middle" font-family="sans-serif" font-size="22" fill="#e5e7eb">' + label + '</text>' +
      '<text x="240" y="168" text-anchor="middle" font-family="sans-serif" font-size="13" fill="#9ca3af">3D 热身动作演示</text>' +
      '</svg>';
    return '<img class="demo-img" src="data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) +
      '" alt="' + attrEsc((altLabel || '动态热身') + ' 3D热身演示') + '" loading="lazy">';
  }

  function renderWarmupMedia(key, altLabel) {
    var m = getMedia(key);
    if (!m) return fallbackImgHtml(altLabel);
    var label = (altLabel || '动态热身') + ' 3D热身演示';
    return '<video class="pre-warmup-video" src="' + attrEsc(m.video) +
      '" poster="' + attrEsc(m.poster) +
      '" autoplay loop muted playsinline preload="metadata"' +
      ' data-remote-video="' + attrEsc(m.remoteVideo) +
      '" data-remote-poster="' + attrEsc(m.remotePoster) +
      '" aria-label="' + attrEsc(label) + '"></video>';
  }

  FP.warmup = {
    media: renderWarmupMedia,
    svg: renderWarmupMedia,
    get: getMedia,
    hasKey: hasKey,
    keys: keys
  };
})(typeof window !== 'undefined' ? window : globalThis);
