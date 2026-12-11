'use strict';

const DEFAULTS = {
  apiKey: '',
  model: 'claude-opus-5-5',
  autoPost: false,
  extra: '',
};

const $ = (id) => document.getElementById(id);

async function load() {
  const cfg = await browser.storage.local.get(DEFAULTS);
  $('apiKey').value = cfg.apiKey;
  $('model').value = cfg.model;
  $('autoPost').checked = cfg.autoPost;
  $('extra').value = cfg.extra;
}

async function save() {
  await browser.storage.local.set({
    apiKey: $('apiKey').value.trim(),
    model: $('model').value,
    autoPost: $('autoPost').checked,
    extra: $('extra').value.trim(),
  });
  $('status').textContent = 'Saved';
  setTimeout(() => { $('status').textContent = ''; }, 2000);
}

$('save').addEventListener('click', save);
load();
