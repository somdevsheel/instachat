// ProfileSettingsScreen's styles, appearance options (themes, borders,
// accents) and the settings Row.
import React from 'react';
import { Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import colors from '../../theme/colors';

export const THEMES = {
  day: {
    background: '#ffffff',
    text: '#000000',
    secondary: '#888888',
    border: '#eeeeee',
    danger: colors.danger,
  },
  night: {
    background: '#000000',
    text: '#ffffff',
    secondary: '#888888',
    border: '#262626',
    danger: colors.danger,
  },
  dark: {
    background: '#1a1a1a',
    text: '#ffffff',
    secondary: '#a8a8a8',
    border: '#2a2a2a',
    danger: '#ff4444',
  },
};

export const BORDER_STYLES = [
  { id: 'none', name: 'None', gradient: null },
  { id: 'instagram', name: 'Instagram', gradient: ['#f09433', '#e6683c', '#dc2743', '#cc2366', '#bc1888'] },
  { id: 'sunset', name: 'Sunset', gradient: ['#ff6b6b', '#feca57', '#ee5a24', '#ee5a24'] },
  { id: 'ocean', name: 'Ocean', gradient: ['#0575e6', '#021b79', '#00d2ff'] },
  { id: 'purple', name: 'Purple Dream', gradient: ['#c471f5', '#fa71cd', '#7b68ee'] },
  { id: 'fire', name: 'Fire', gradient: ['#ff0844', '#ffb199', '#ff6348'] },
  { id: 'mint', name: 'Mint', gradient: ['#00f260', '#0575e6', '#00d2ff'] },
];

export const ACCENT_COLORS = [
  { id: 'blue', color: colors.accent },
  { id: 'purple', color: '#8b5cf6' },
  { id: 'pink', color: '#ec4899' },
  { id: 'green', color: '#10b981' },
  { id: 'orange', color: '#f97316' },
  { id: 'red', color: '#ef4444' },
];

export const Row = ({ label, onPress, danger, theme }) => (
  <TouchableOpacity style={[styles.row, { borderBottomColor: theme.border }]} onPress={onPress}>
    <Text style={[styles.text, { color: theme.text }, danger && { color: theme.danger }]}>
      {label}
    </Text>
    {!danger && <Ionicons name="chevron-forward" size={18} color={theme.secondary} />}
  </TouchableOpacity>
);

export const styles = StyleSheet.create({
  container: {
    flex: 1,
  },

  backgroundImage: {
    flex: 1,
  },

  content: {
    flex: 1,
    padding: 20,
  },

  header: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 20,
  },

  row: {
    paddingVertical: 16,
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },

  text: {
    fontSize: 16,
  },

  divider: {
    height: 20,
  },

  /* MODAL */
  modalContainer: {
    flex: 1,
  },

  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
  },

  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
  },

  modalContent: {
    flex: 1,
    padding: 20,
  },

  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginTop: 20,
    marginBottom: 12,
  },

  /* THEME GRID */
  themeGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
  },

  themeCard: {
    flex: 1,
    marginHorizontal: 4,
    borderRadius: 12,
    padding: 12,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },

  themePreview: {
    width: 60,
    height: 80,
    borderRadius: 8,
    overflow: 'hidden',
    marginBottom: 8,
  },

  themePreviewHeader: {
    height: 20,
    backgroundColor: '#333',
    marginBottom: 4,
  },

  themePreviewContent: {
    flex: 1,
    backgroundColor: '#555',
  },

  themeName: {
    fontSize: 12,
    fontWeight: '600',
  },

  /* COLOR GRID */
  colorGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 10,
  },

  colorCircle: {
    width: 50,
    height: 50,
    borderRadius: 25,
    margin: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },

  colorCircleSelected: {
    borderWidth: 3,
    borderColor: '#fff',
  },

  /* BORDER STYLES */
  borderCard: {
    marginRight: 16,
    padding: 12,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: 'transparent',
  },

  borderPreview: {
    width: 60,
    height: 60,
    borderRadius: 30,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },

  borderPreviewInner: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#888',
  },

  borderName: {
    fontSize: 12,
    fontWeight: '600',
  },

  /* BACKGROUND */
  backgroundSection: {
    marginBottom: 20,
  },

  uploadButton: {
    height: 120,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },

  uploadText: {
    marginTop: 8,
    fontSize: 14,
    fontWeight: '600',
  },

  backgroundPreviewContainer: {
    height: 200,
    borderRadius: 12,
    overflow: 'hidden',
  },

  backgroundPreview: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },

  removeButton: {
    position: 'absolute',
    top: 10,
    right: 10,
  },

  /* PREVIEW */
  previewContainer: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
  },

  previewHeader: {
    marginBottom: 16,
  },

  previewUsername: {
    fontSize: 16,
    fontWeight: '700',
  },

  previewAvatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: '#888',
    marginBottom: 16,
  },

  previewButton: {
    paddingHorizontal: 24,
    paddingVertical: 8,
    borderRadius: 8,
  },

  previewButtonText: {
    color: '#fff',
    fontWeight: '600',
    fontSize: 14,
  },
});
