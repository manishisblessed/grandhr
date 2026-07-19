import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as SecureStore from 'expo-secure-store';
import api from './api';
import { API_BASE_URL, TOKEN_KEY } from '../constants/config';

export interface GeneratedDocument {
  id: string;
  documentType: string;
  title: string;
  createdAt: string;
  metadata?: Record<string, any>;
}

function safeFileName(title: string): string {
  const base = (title || 'document').replace(/[^a-z0-9\-_ ]/gi, '').trim().replace(/\s+/g, '_');
  return `${base || 'document'}.pdf`;
}

export const DocumentService = {
  getMyDocuments: () =>
    api.get<{ documents: GeneratedDocument[] }>('/generated-documents'),

  getById: (id: string) =>
    api.get<{ document: GeneratedDocument }>(`/generated-documents/${id}`),

  delete: (id: string) => api.delete(`/generated-documents/${id}`),

  /**
   * Download the server-rendered PDF for a generated document (authenticated),
   * then hand it to the OS share sheet so the user can open/save/print it.
   * Returns false when there's nothing to share (e.g. sharing unavailable).
   */
  async downloadAndShare(id: string, title: string): Promise<boolean> {
    const token = await SecureStore.getItemAsync(TOKEN_KEY);
    const target = `${FileSystem.cacheDirectory}${safeFileName(title)}`;
    const url = `${API_BASE_URL}/generated-documents/${id}/pdf`;

    const result = await FileSystem.downloadAsync(url, target, {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });

    if (result.status !== 200) {
      throw new Error(`Download failed (${result.status})`);
    }

    const canShare = await Sharing.isAvailableAsync();
    if (!canShare) return false;

    await Sharing.shareAsync(result.uri, {
      mimeType: 'application/pdf',
      dialogTitle: title,
      UTI: 'com.adobe.pdf',
    });
    return true;
  },
};
