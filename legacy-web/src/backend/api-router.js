// TEXT2KV Pro v17.0 — Internal API router (/api/)

import { apiList, apiSave, apiDelete, apiRename, apiPin, apiSaveTags,
         apiHistory, apiHistoryView, apiHistoryRestore, apiHistorySettingsGet, apiHistorySettingsSave } from './doc-api.js';
import { apiShare, apiDocShare, apiListShares, apiDeleteShare } from './share-api.js';
import { apiFolderList, apiFolderCreate, apiFolderDelete, apiFolderRename, apiFolderMove } from './folder-api.js';
import { jsonResp } from './utils.js';

export async function routeAPI(KV, api, req) {
  if (api === 'list')          return apiList(KV);
  if (api === 'save')          return apiSave(KV, req);
  if (api === 'delete')        return apiDelete(KV, req);
  if (api === 'rename')        return apiRename(KV, req);
  if (api === 'pin')           return apiPin(KV, req);
  if (api === 'share')         return apiShare(KV, req);
  if (api === 'doc-share')     return apiDocShare(KV, req);
  if (api === 'shares') {
    if (req.method === 'GET')    return apiListShares(KV);
    if (req.method === 'DELETE') return apiDeleteShare(KV, req);
  }
  if (api === 'folders') {
    if (req.method === 'GET')    return apiFolderList(KV);
    if (req.method === 'POST')   return apiFolderCreate(KV, req);
    if (req.method === 'DELETE') return apiFolderDelete(KV, req);
  }
  if (api === 'folder-rename') return apiFolderRename(KV, req);
  if (api === 'folder-move')   return apiFolderMove(KV, req);
  if (api === 'save-tags')     return apiSaveTags(KV, req);
  if (api === 'history')       return apiHistory(KV, req);
  if (api === 'history-view')  return apiHistoryView(KV, req);
  if (api === 'history-restore') return apiHistoryRestore(KV, req);
  if (api === 'history-settings') {
    if (req.method === 'GET')  return apiHistorySettingsGet(KV);
    if (req.method === 'POST') return apiHistorySettingsSave(KV, req);
  }
  return jsonResp({ error: 'Not found' }, 404);
}
