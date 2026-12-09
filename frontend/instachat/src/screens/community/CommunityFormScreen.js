/**
 * Create or edit a group, event or listing.
 *   route params: { kind: 'groups' | 'events' | 'marketplace', item? }
 * Events take a date (YYYY-MM-DD) and a time (HH:MM, 24-hour) in local time.
 */
import React, { useState } from 'react';
import { ScrollView, Text, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as groupApi from '@instachat/shared/src/api/Group.api';
import * as eventApi from '@instachat/shared/src/api/Event.api';
import * as marketplaceApi from '@instachat/shared/src/api/Marketplace.api';
import { ROUTES } from '../../navigation/routes.constants';
import { Header, Field, Chips, PhotoPicker, Button, uploadPhotos, photosFromUrls, s } from './common';

const pad = (n) => String(n).padStart(2, '0');
const toDateParts = (d) => {
  if (!d) return { date: '', time: '' };
  const x = new Date(d);
  return {
    date: `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`,
    time: `${pad(x.getHours())}:${pad(x.getMinutes())}`,
  };
};
const fromDateParts = (date, time) => {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date.trim());
  const tm = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!dm || !tm) return null;
  const d = new Date(+dm[1], +dm[2] - 1, +dm[3], +tm[1], +tm[2]);
  return isNaN(d.getTime()) || d.getMonth() !== +dm[2] - 1 ? null : d;
};

const TITLES = {
  groups: ['New group', 'Edit group'],
  events: ['New event', 'Edit event'],
  marketplace: ['New listing', 'Edit listing'],
};

export default function CommunityFormScreen({ navigation, route }) {
  const { kind, item } = route.params || {};
  const editing = !!item;
  const parts = toDateParts(item?.date);

  const [name, setName] = useState(item?.name || item?.title || '');
  const [description, setDescription] = useState(item?.description || '');
  const [location, setLocation] = useState(item?.location || '');
  const [date, setDate] = useState(parts.date);
  const [time, setTime] = useState(parts.time);
  const [price, setPrice] = useState(item ? String(item.price ?? '') : '');
  const [category, setCategory] = useState(item?.category || 'Other');
  const [photos, setPhotos] = useState(
    photosFromUrls(kind === 'marketplace' ? item?.images || [] : item?.coverImage ? [item.coverImage] : [])
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    setError('');
    if (!name.trim()) return setError(kind === 'marketplace' ? 'Add a title' : 'Add a name');
    let when = null;
    if (kind === 'events') {
      when = fromDateParts(date, time);
      if (!when) return setError('Enter the date as YYYY-MM-DD and the time as HH:MM');
    }
    if (kind === 'marketplace' && (price === '' || isNaN(Number(price)) || Number(price) < 0)) {
      return setError('Enter a price (0 for free)');
    }

    setBusy(true);
    try {
      const keys = await uploadPhotos(photos);
      let res;
      if (kind === 'groups') {
        const body = { name: name.trim(), description };
        const coverChanged = (photos[0]?.uri || null) !== (item?.coverImage || null);
        res = editing
          ? await groupApi.updateGroup(item._id, coverChanged ? { ...body, coverImageKey: keys[0] || null } : body)
          : await groupApi.createGroup({ ...body, coverImageKey: keys[0] });
      } else if (kind === 'events') {
        const body = { name: name.trim(), description, location, date: when.toISOString() };
        const coverChanged = (photos[0]?.uri || null) !== (item?.coverImage || null);
        res = editing
          ? await eventApi.updateEvent(item._id, coverChanged ? { ...body, coverImageKey: keys[0] || null } : body)
          : await eventApi.createEvent({ ...body, coverImageKey: keys[0] });
      } else {
        const body = { title: name.trim(), description, location, category, price: Number(price), imageKeys: keys };
        res = editing ? await marketplaceApi.updateListing(item._id, body) : await marketplaceApi.createListing(body);
      }

      const id = res.data._id;
      if (editing) {
        navigation.goBack();
      } else {
        const route =
          kind === 'groups'
            ? [ROUTES.GROUP_DETAIL, { groupId: id }]
            : kind === 'events'
              ? [ROUTES.EVENT_DETAIL, { eventId: id }]
              : [ROUTES.LISTING_DETAIL, { listingId: id }];
        navigation.replace(...route);
      }
    } catch (err) {
      setError(err?.response?.data?.message || err.message || "Couldn't save");
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={s.container} edges={['top', 'bottom']}>
      <Header title={TITLES[kind][editing ? 1 : 0]} onBack={() => navigation.goBack()} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
          <PhotoPicker
            items={photos}
            onChange={setPhotos}
            max={kind === 'marketplace' ? 6 : 1}
            label={kind === 'marketplace' ? 'Add photos' : 'Cover photo'}
          />
          <Field
            label={kind === 'marketplace' ? 'Title' : 'Name'}
            value={name}
            onChangeText={setName}
            maxLength={100}
          />
          {kind === 'events' && (
            <>
              <Field label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} placeholder="2026-12-31" />
              <Field label="Time (HH:MM, 24-hour)" value={time} onChangeText={setTime} placeholder="18:30" />
            </>
          )}
          {kind === 'marketplace' && (
            <>
              <Field label="Price" value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="0 for free" />
              <Text style={s.label}>Category</Text>
              <Chips options={marketplaceApi.LISTING_CATEGORIES} value={category} onChange={setCategory} />
            </>
          )}
          {kind !== 'groups' && <Field label="Location" value={location} onChangeText={setLocation} />}
          <Field
            label="Description"
            value={description}
            onChangeText={setDescription}
            multiline
            maxLength={kind === 'marketplace' ? 2000 : 1000}
          />
          {!!error && <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text>}
          <Button label={busy ? 'Saving…' : editing ? 'Save' : 'Create'} onPress={save} disabled={busy} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
