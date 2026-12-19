'use strict';

const { contextBridge } = require('electron');

const DEFAULT_API_URL = 'https://typingmaster-api.onrender.com';

contextBridge.exposeInMainWorld('__KEYSTRA_DESKTOP__', true);
contextBridge.exposeInMainWorld(
  '__KEYSTRA_API_URL__',
  process.env.KEYSTRA_API_URL || DEFAULT_API_URL,
);
