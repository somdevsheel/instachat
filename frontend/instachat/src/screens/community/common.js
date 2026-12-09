/**
 * Pieces shared by the community screens (groups, events, marketplace).
 */
import React from 'react';
import { View, Text, TextInput, TouchableOpacity, Image, StyleSheet, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import colors from '../../theme/colors';
import { uploadChatMedia } from '../../utils/uploadChatMedia';

export const Header = ({ title, onBack, right }) => (
  <View style={s.header}>
    <TouchableOpacity onPress={onBack} accessibilityLabel="Back" hitSlop={10}>
      <Ionicons name="arrow-back" size={24} color={colors.textPrimary} />
    </TouchableOpacity>
    <Text style={s.headerTitle} numberOfLines={1}>{title}</Text>
    <View style={s.headerRight}>{right}</View>
  </View>
);

export const Button = ({ label, onPress, secondary, disabled, danger, style }) => (
  <TouchableOpacity
    onPress={onPress}
    disabled={disabled}
    accessibilityRole="button"
    style={[s.button, secondary && s.buttonSecondary, danger && s.buttonDanger, disabled && { opacity: 0.5 }, style]}
  >
    <Text style={[s.buttonText, (secondary || danger) && s.buttonTextSecondary, danger && { color: colors.danger }]}>
      {label}
    </Text>
  </TouchableOpacity>
);

export const Field = ({ label, ...props }) => (
  <View style={{ marginBottom: 12 }}>
    <Text style={s.label}>{label}</Text>
    <TextInput
      placeholderTextColor={colors.textFaint}
      style={[s.input, props.multiline && { minHeight: 80, textAlignVertical: 'top' }]}
      accessibilityLabel={label}
      {...props}
    />
  </View>
);

export const Chips = ({ options, value, onChange }) => (
  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
    {options.map((o) => {
      const v = typeof o === 'string' ? o : o.value;
      const label = typeof o === 'string' ? o : o.label;
      const active = v === value;
      return (
        <TouchableOpacity
          key={v}
          onPress={() => onChange(v)}
          style={[s.chip, active && s.chipActive]}
          accessibilityRole="button"
          accessibilityState={{ selected: active }}
        >
          <Text style={[s.chipText, active && s.chipTextActive]}>{label}</Text>
        </TouchableOpacity>
      );
    })}
  </ScrollView>
);

/**
 * Photo picker. `items`: [{ uri, key? }] — existing photos carry their
 * storage key; new ones are uploaded by uploadPhotos on save.
 */
export const PhotoPicker = ({ items, onChange, max = 1, label = 'Add photo' }) => {
  const pick = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return;
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: max > 1,
      selectionLimit: max - items.length,
      quality: 0.85,
    });
    if (result.canceled) return;
    const picked = result.assets.map((a) => ({ uri: a.uri, asset: { ...a, type: 'image' } }));
    onChange(max === 1 ? picked.slice(0, 1) : [...items, ...picked].slice(0, max));
  };
  return (
    <View style={s.photos}>
      {items.map((p, i) => (
        <View key={p.uri} style={s.photo}>
          <Image source={{ uri: p.uri }} style={s.photoImg} />
          <TouchableOpacity
            style={s.photoRemove}
            onPress={() => onChange(items.filter((_, j) => j !== i))}
            accessibilityLabel={`Remove photo ${i + 1}`}
          >
            <Ionicons name="close" size={14} color="#fff" />
          </TouchableOpacity>
        </View>
      ))}
      {items.length < max && (
        <TouchableOpacity style={s.photoAdd} onPress={pick} accessibilityRole="button">
          <Ionicons name="image-outline" size={22} color={colors.textSecondary} />
          <Text style={s.photoAddText}>{label}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

/** Uploads new photos; returns every photo's key in order. */
export const uploadPhotos = async (items) => {
  const keys = [];
  for (const p of items) {
    if (p.key) keys.push(p.key);
    else if (p.asset) keys.push((await uploadChatMedia(p.asset, 'posts')).key);
  }
  return keys;
};

/** Existing photo URLs → picker items. */
export const photosFromUrls = (urls = []) =>
  urls.filter(Boolean).map((uri) => {
    const m = /^https?:\/\/[^/]+\/(.+)$/.exec(uri);
    return { uri, key: m ? decodeURIComponent(m[1]) : undefined };
  });

export const Empty = ({ icon = 'albums-outline', text, action }) => (
  <View style={s.empty}>
    <Ionicons name={icon} size={48} color={colors.textFaint} />
    <Text style={s.emptyText}>{text}</Text>
    {action}
  </View>
);

export const formatDate = (d) =>
  new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  headerTitle: { flex: 1, color: colors.textPrimary, fontSize: 18, fontWeight: '700' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  button: {
    backgroundColor: colors.accent,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: 'center',
  },
  buttonSecondary: { backgroundColor: colors.surfaceRaised },
  buttonDanger: { backgroundColor: colors.surfaceRaised },
  buttonText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  buttonTextSecondary: { color: colors.textPrimary },
  label: { color: colors.textSecondary, fontSize: 13, marginBottom: 6 },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: colors.textPrimary,
    fontSize: 15,
  },
  chips: { gap: 8, paddingVertical: 4 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: colors.surfaceRaised,
  },
  chipActive: { backgroundColor: colors.accent },
  chipText: { color: colors.textSecondary, fontSize: 13, fontWeight: '600' },
  chipTextActive: { color: '#fff' },
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  photo: { width: 80, height: 80 },
  photoImg: { width: '100%', height: '100%', borderRadius: 8 },
  photoRemove: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoAdd: {
    width: 80,
    height: 80,
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoAddText: { color: colors.textSecondary, fontSize: 11, marginTop: 4, textAlign: 'center' },
  empty: { alignItems: 'center', padding: 40, gap: 12 },
  emptyText: { color: colors.textSecondary, textAlign: 'center' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: 12,
    marginBottom: 12,
  },
  cardTitle: { color: colors.textPrimary, fontSize: 16, fontWeight: '700' },
  muted: { color: colors.textSecondary, fontSize: 13, marginTop: 2 },
  cover: { width: '100%', aspectRatio: 16 / 9, borderRadius: 8, marginBottom: 8, backgroundColor: colors.surfaceRaised },
  section: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
  },
  sectionTitle: { color: colors.textPrimary, fontSize: 15, fontWeight: '700', marginBottom: 8 },
  body: { color: colors.textPrimary, fontSize: 14, lineHeight: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  avatar: { width: 32, height: 32, borderRadius: 16 },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.surfaceRaised,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginTop: 4,
  },
  badgeText: { color: colors.accentLight, fontSize: 11, fontWeight: '700' },
  error: { color: colors.danger, marginVertical: 8 },
});
