'use strict';

// Runs on bsky.app. When Post is clicked (or Ctrl+Enter is pressed) and an
// attached image has no alt text, this holds the post, asks the background
// script for alt text, and types it into Bluesky's own alt text dialog.
//
// Selectors come from bluesky-social/social-app:
//   src/view/com/composer/Composer.tsx          composePostView, composerPublishBtn
//   src/view/com/composer/photos/Gallery.tsx    altTextButton
// The alt text dialog saves whatever is in its textarea when it closes.

(() => {
  const SEL = {
    composer: '[data-testid="composePostView"]',
    publish: '[data-testid="composerPublishBtn"]',
    altBtn: '[data-testid="altTextButton"]',
  };
  const MAX_SIDE = 1568; // px; larger images are scaled down before upload

  const handled = new Set(); // src of every image already checked or filled
  let busy = false;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  async function waitFor(fn, timeout = 4000) {
    const end = Date.now() + timeout;
    for (;;) {
      const value = fn();
      if (value) return value;
      if (Date.now() > end) return null;
      await sleep(50);
    }
  }

  // ---- status box ---------------------------------------------------------

  let box = null;
  let boxTimer = null;

  function toast(title, lines = [], ttl = 0) {
    if (!box) {
      box = document.createElement('div');
      box.setAttribute('role', 'status');
      box.setAttribute('aria-live', 'polite');
      box.style.cssText = [
        'position:fixed', 'right:16px', 'bottom:16px', 'z-index:2147483647',
        'max-width:380px', 'max-height:60vh', 'overflow:auto',
        'padding:12px 14px', 'border-radius:10px',
        'background:#16202b', 'color:#fff', 'border:1px solid #3b82f6',
        'font:14px/1.4 system-ui,sans-serif', 'box-shadow:0 4px 16px rgba(0,0,0,.4)',
        'cursor:pointer', 'white-space:pre-wrap',
      ].join(';');
      box.title = 'Click to dismiss';
      box.addEventListener('click', hideToast);
      document.body.appendChild(box);
    }
    clearTimeout(boxTimer);
    box.textContent = '';
    const head = document.createElement('div');
    head.style.fontWeight = '600';
    head.textContent = title;
    box.appendChild(head);
    for (const line of lines) {
      const p = document.createElement('div');
      p.style.cssText = 'margin-top:8px;opacity:.9';
      p.textContent = line;
      box.appendChild(p);
    }
    box.style.display = 'block';
    if (ttl) boxTimer = setTimeout(hideToast, ttl);
  }

  function hideToast() {
    clearTimeout(boxTimer);
    if (box) box.style.display = 'none';
  }

  // ---- composer helpers ---------------------------------------------------

  function pendingItems() {
    return [...document.querySelectorAll(SEL.altBtn)]
      .map((btn) => ({ btn, img: btn.parentElement && btn.parentElement.querySelector('img') }))
      .filter((item) => item.img && item.img.src && !handled.has(item.img.src));
  }

  // Text of the post this image belongs to (a thread has one editor per post).
  function postTextFor(el) {
    for (let node = el.parentElement; node; node = node.parentElement) {
      const editor = node.querySelector('[contenteditable="true"]');
      if (editor) return (editor.innerText || '').trim().slice(0, 2000);
      if (node.matches(SEL.composer)) break;
    }
    return '';
  }

  function encode(img) {
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // JPEG has no transparency
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', 0.9);
    return { mediaType: 'image/jpeg', data: url.slice(url.indexOf(',') + 1) };
  }

  // ---- alt text dialog ----------------------------------------------------

  async function openDialog(altBtn) {
    const before = new Set(document.querySelectorAll('textarea'));
    altBtn.click();
    const textarea = await waitFor(() =>
      [...document.querySelectorAll('textarea')].find((t) => !before.has(t)));
    if (!textarea) throw new Error("Could not open Bluesky's alt text dialog.");
    return textarea;
  }

  // React controls the textarea, so set the value through the native setter
  // and fire an input event for React to pick up.
  function setValue(textarea, text) {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
    setter.call(textarea, text);
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function key(el, init) {
    el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
  }

  async function closeDialog(textarea, save) {
    const gone = () => !textarea.isConnected;
    const dialog = textarea.closest('[role="dialog"]') || document;
    const attempts = [
      () => {
        const saveBtn = save && dialog.querySelector('[aria-label="Save"]');
        if (saveBtn) saveBtn.click();
        return Boolean(saveBtn);
      },
      // Ctrl+Enter closes (and saves) the dialog in any interface language.
      () => { key(textarea, { key: 'Enter', code: 'Enter', ctrlKey: true }); return true; },
      () => { key(textarea, { key: 'Escape', code: 'Escape' }); return true; },
    ];
    for (const attempt of attempts) {
      if (gone()) break;
      if (attempt()) await waitFor(gone, 1500);
    }
    if (!gone()) throw new Error("Could not close Bluesky's alt text dialog.");
    await sleep(150); // let the close animation and state update settle
  }

  // ---- main flow ----------------------------------------------------------

  async function run() {
    busy = true;
    const items = pendingItems();
    const written = [];
    let openTextarea = null;
    try {
      for (let i = 0; i < items.length; i++) {
        const { btn, img } = items[i];
        const src = img.src;
        toast(`Writing alt text for image ${i + 1} of ${items.length}…`);

        openTextarea = await openDialog(btn);
        if (openTextarea.value.trim()) {
          // The author already wrote alt text for this one.
          await closeDialog(openTextarea, false);
          openTextarea = null;
          handled.add(src);
          continue;
        }

        const reply = await browser.runtime.sendMessage({
          type: 'alt',
          image: encode(img),
          postText: postTextFor(btn),
        });
        if (!reply || reply.error) throw new Error((reply && reply.error) || 'No reply from the extension.');

        if (!openTextarea.isConnected) throw new Error('The alt text dialog was closed before the text arrived.');
        setValue(openTextarea, reply.text);
        await closeDialog(openTextarea, true);
        openTextarea = null;
        handled.add(src);
        written.push(reply.text);
      }
    } catch (err) {
      if (openTextarea && openTextarea.isConnected) {
        try { await closeDialog(openTextarea, false); } catch (_) { /* leave it open */ }
      }
      // Don't hold the post hostage: the next click on Post goes through.
      for (const item of items) handled.add(item.img.src);
      busy = false;
      toast('Alt text failed', [
        String((err && err.message) || err),
        'Click Post again to publish without it, or add alt text by hand first.',
      ]);
      return;
    }
    busy = false;

    const { autoPost } = await browser.storage.local.get({ autoPost: false });
    const publish = document.querySelector(SEL.publish);

    if (written.length === 0) {
      // Every image already had alt text; carry on with the post.
      hideToast();
      if (publish) publish.click();
      return;
    }
    if (autoPost && publish) {
      toast('Alt text added. Posting…', written, 8000);
      publish.click();
      return;
    }
    toast('Alt text added. Click Post again to publish.', [
      ...written,
      'To change it, click ALT on the image first.',
    ]);
  }

  function intercept(event) {
    if (busy) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (pendingItems().length === 0) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    run();
  }

  // Capture phase on window, so this runs before Bluesky's own handlers.
  // Only real user input is intercepted: the clicks and key presses this
  // script generates itself (isTrusted === false) pass straight through.
  window.addEventListener('click', (event) => {
    if (!event.isTrusted) return;
    if (event.target.closest && event.target.closest(SEL.publish)) intercept(event);
  }, true);

  window.addEventListener('keydown', (event) => {
    if (!event.isTrusted) return;
    if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
    if (event.target.closest && event.target.closest(SEL.composer)) intercept(event);
  }, true);
})();
