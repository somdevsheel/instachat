/**
 * An event: details, RSVP, who's going, invite people (if going),
 * edit/delete for the host.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, Image, ScrollView, Alert, Modal, FlatList, TouchableOpacity, TextInput, ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as eventApi from '@instachat/shared/src/api/Event.api';
import { getMutualFollowers, searchUsers } from '@instachat/shared/src/api/User.api';
import { ROUTES } from '../../navigation/routes.constants';
import colors from '../../theme/colors';
import { avatarSource } from '../../utils/avatar';
import { Header, Button, Empty, formatDate, s } from './common';
import usePullToRefresh from '../../hooks/usePullToRefresh';

function InviteSheet({ visible, event, onClose }) {
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState([]);
  const [selected, setSelected] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return undefined;
    const t = setTimeout(async () => {
      try {
        const res = query.trim() ? await searchUsers(encodeURIComponent(query.trim())) : await getMutualFollowers();
        const going = new Set((event.attendees || []).map((a) => String(a._id)));
        setPeople((res?.data || []).filter((u) => !going.has(String(u._id))));
      } catch {
        setPeople([]);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [visible, query, event]);

  const ids = Object.keys(selected).filter((k) => selected[k]);
  const send = async () => {
    setBusy(true);
    try {
      const res = await eventApi.inviteToEvent(event._id, ids);
      Alert.alert('Invites sent', `Invited ${res.data.invited}${res.data.skipped ? ` (${res.data.skipped} already invited or going)` : ''}.`);
      setSelected({});
      onClose();
    } catch (err) {
      Alert.alert("Couldn't invite", err?.response?.data?.message || 'Try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={s.container}>
        <Header title="Invite people" onBack={onClose} />
        <View style={{ padding: 16, gap: 8, flex: 1 }}>
          <Text style={s.muted}>You can invite people you follow or who follow you.</Text>
          <TextInput
            style={s.input}
            placeholder="Search"
            placeholderTextColor={colors.textFaint}
            value={query}
            onChangeText={setQuery}
            accessibilityLabel="Search people"
          />
          <FlatList
            data={people}
            keyExtractor={(u) => u._id}
            renderItem={({ item: u }) => (
              <TouchableOpacity
                style={s.row}
                onPress={() => setSelected((v) => ({ ...v, [u._id]: !v[u._id] }))}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: !!selected[u._id] }}
              >
                <Image source={avatarSource(u.profilePicture)} style={s.avatar} />
                <Text style={[s.body, { flex: 1 }]}>{u.username}</Text>
                <Ionicons
                  name={selected[u._id] ? 'checkmark-circle' : 'ellipse-outline'}
                  size={22}
                  color={selected[u._id] ? colors.accent : colors.textFaint}
                />
              </TouchableOpacity>
            )}
          />
          <Button label={busy ? 'Sending…' : `Invite${ids.length ? ` ${ids.length}` : ''}`} disabled={!ids.length || busy} onPress={send} />
        </View>
      </SafeAreaView>
    </Modal>
  );
}

export default function EventDetailScreen({ navigation, route }) {
  const { eventId } = route.params;
  const [event, setEvent] = useState(null);
  const [missing, setMissing] = useState(false);
  const [inviting, setInviting] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await eventApi.getEventById(eventId);
      setEvent(res.data);
    } catch {
      setMissing(true);
    }
  }, [eventId]);
  const { refreshing, onRefresh } = usePullToRefresh(load);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const rsvp = async () => {
    try {
      await eventApi.toggleRsvp(eventId);
      load();
    } catch (err) {
      Alert.alert("Couldn't update", err?.response?.data?.message || 'Try again.');
    }
  };

  const remove = () =>
    Alert.alert('Delete event', `Delete "${event.name}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await eventApi.deleteEvent(eventId);
            navigation.goBack();
          } catch (err) {
            Alert.alert("Couldn't delete", err?.response?.data?.message || 'Try again.');
          }
        },
      },
    ]);

  if (missing || !event) {
    return (
      <SafeAreaView style={s.container}>
        <Header title="Event" onBack={() => navigation.goBack()} />
        {missing ? (
          <Empty icon="calendar-outline" text="This event isn't available." />
        ) : (
          <ActivityIndicator style={{ marginTop: 40 }} color={colors.accent} />
        )}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.container} edges={['top', 'bottom']}>
      <Header title={event.name} onBack={() => navigation.goBack()} />
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textSecondary} />}
        {!!event.coverImage && <Image source={{ uri: event.coverImage }} style={s.cover} />}
        <Text style={[s.cardTitle, { fontSize: 22 }]}>
          {event.name}
          {event.isPast ? '  (ended)' : ''}
        </Text>
        <Text style={s.muted}>🗓 {formatDate(event.date)}</Text>
        {!!event.location && <Text style={s.muted}>📍 {event.location}</Text>}
        <Text style={s.muted}>
          Hosted by {event.host?.username} · {event.attendeesCount} going
          {event.isHost && event.invitedCount ? ` · ${event.invitedCount} invited` : ''}
        </Text>

        <View style={{ flexDirection: 'row', gap: 8, marginVertical: 12, flexWrap: 'wrap' }}>
          {event.isHost ? (
            <>
              <Button label="Edit" secondary onPress={() => navigation.navigate(ROUTES.COMMUNITY_FORM, { kind: 'events', item: event })} />
              <Button label="Delete" danger onPress={remove} />
            </>
          ) : (
            !event.isPast && (
              <Button
                label={event.isGoing ? 'Not going' : event.isInvited ? 'Accept invite' : 'Going'}
                secondary={event.isGoing}
                onPress={rsvp}
              />
            )
          )}
          {event.isGoing && !event.isPast && <Button label="Invite" onPress={() => setInviting(true)} />}
        </View>

        {!!event.description && (
          <View style={s.section}>
            <Text style={s.body}>{event.description}</Text>
          </View>
        )}

        <View style={s.section}>
          <Text style={s.sectionTitle}>Going ({event.attendeesCount})</Text>
          {event.attendees.map((a) => (
            <TouchableOpacity
              key={a._id}
              style={s.row}
              onPress={() => navigation.navigate(ROUTES.USER_PROFILE, { username: a.username })}
            >
              <Image source={avatarSource(a.profilePicture)} style={s.avatar} />
              <Text style={s.body}>
                {a.username}
                {String(a._id) === String(event.host?._id) ? '  · host' : ''}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
      <InviteSheet visible={inviting} event={event} onClose={() => setInviting(false)} />
    </SafeAreaView>
  );
}
