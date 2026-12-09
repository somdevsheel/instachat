/**
 * Groups, events and marketplace: one screen, three sections, each with
 * search, its own filters, and a create button.
 *   route params: { section?: 'groups' | 'events' | 'marketplace' }
 */
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, FlatList, TextInput, TouchableOpacity, Image, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import * as groupApi from '@instachat/shared/src/api/Group.api';
import * as eventApi from '@instachat/shared/src/api/Event.api';
import * as marketplaceApi from '@instachat/shared/src/api/Marketplace.api';
import { ROUTES } from '../../navigation/routes.constants';
import colors from '../../theme/colors';
import { Header, Chips, Empty, Button, formatDate, s } from './common';

const SECTIONS = [
  { value: 'groups', label: 'Groups' },
  { value: 'events', label: 'Events' },
  { value: 'marketplace', label: 'Marketplace' },
];
const FILTERS = {
  groups: [
    { value: 'all', label: 'Discover' },
    { value: 'mine', label: 'Your groups' },
  ],
  events: [
    { value: 'upcoming', label: 'Upcoming' },
    { value: 'mine', label: 'Going & invited' },
    { value: 'past', label: 'Past' },
  ],
  marketplace: [
    { value: 'browse', label: 'Browse' },
    { value: 'mine', label: 'Your listings' },
  ],
};

const load = (section, filter, q, extra) => {
  if (section === 'groups') return groupApi.getGroups({ q, filter: filter === 'mine' ? 'mine' : undefined });
  if (section === 'events') return eventApi.getEvents({ q, when: filter });
  return marketplaceApi.getListings(
    filter === 'mine'
      ? { seller: 'me', q, sort: extra.sort }
      : { q, category: extra.category === 'All' ? undefined : extra.category, sort: extra.sort }
  );
};

export default function CommunityScreen({ navigation, route }) {
  const [section, setSection] = useState(route?.params?.section || 'groups');
  const [filter, setFilter] = useState(FILTERS[route?.params?.section || 'groups'][0].value);
  const [query, setQuery] = useState('');
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('All');
  const [sort, setSort] = useState('newest');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setQ(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await load(section, filter, q, { category, sort });
      setItems(res?.data || []);
    } catch {
      setError("Couldn't load this. Pull down to try again.");
    } finally {
      setLoading(false);
    }
  }, [section, filter, q, category, sort]);

  // Reload when coming back from a detail/create screen.
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh])
  );

  const changeSection = (next) => {
    setSection(next);
    setFilter(FILTERS[next][0].value);
    setItems([]);
  };

  const create = () => navigation.navigate(ROUTES.COMMUNITY_FORM, { kind: section });

  const open = (item) => {
    if (section === 'groups') navigation.navigate(ROUTES.GROUP_DETAIL, { groupId: item._id });
    else if (section === 'events') navigation.navigate(ROUTES.EVENT_DETAIL, { eventId: item._id });
    else navigation.navigate(ROUTES.LISTING_DETAIL, { listingId: item._id });
  };

  const renderItem = ({ item }) => {
    if (section === 'marketplace') {
      return (
        <TouchableOpacity style={[s.card, { flexDirection: 'row', gap: 12 }]} onPress={() => open(item)}>
          {item.images?.[0] ? (
            <Image source={{ uri: item.images[0] }} style={{ width: 84, height: 84, borderRadius: 8 }} />
          ) : (
            <View style={{ width: 84, height: 84, borderRadius: 8, backgroundColor: colors.surfaceRaised }} />
          )}
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.accentLight, fontWeight: '800', fontSize: 16 }}>
              {marketplaceApi.formatPrice(item.price)}
              {item.isSold ? '  · Sold' : ''}
            </Text>
            <Text style={s.cardTitle} numberOfLines={2}>{item.title}</Text>
            <Text style={s.muted}>
              {item.category}
              {item.location ? ` · ${item.location}` : ''}
            </Text>
          </View>
        </TouchableOpacity>
      );
    }
    const isEvent = section === 'events';
    return (
      <TouchableOpacity style={s.card} onPress={() => open(item)}>
        {!!item.coverImage && <Image source={{ uri: item.coverImage }} style={s.cover} />}
        <Text style={s.cardTitle}>{item.name}</Text>
        {isEvent ? (
          <>
            <Text style={s.muted}>{formatDate(item.date)}</Text>
            {!!item.location && <Text style={s.muted}>📍 {item.location}</Text>}
            <Text style={s.muted}>
              {item.attendeesCount} going · hosted by {item.host?.username}
            </Text>
          </>
        ) : (
          <Text style={s.muted}>
            {item.membersCount} member{item.membersCount === 1 ? '' : 's'} · by {item.creator?.username}
          </Text>
        )}
        {(item.isAdmin || item.isHost || (isEvent && item.isInvited && !item.isGoing) || item.isMember || item.isGoing) && (
          <View style={s.badge}>
            <Text style={s.badgeText}>
              {item.isHost
                ? 'Hosting'
                : item.isAdmin
                  ? 'Admin'
                  : isEvent
                    ? item.isGoing
                      ? 'Going'
                      : 'Invited'
                    : 'Member'}
            </Text>
          </View>
        )}
      </TouchableOpacity>
    );
  };

  const emptyText = q
    ? `Nothing matches "${q}".`
    : {
        groups: filter === 'mine' ? "You haven't joined any groups yet." : 'No groups yet. Start one!',
        events:
          filter === 'past' ? 'No past events.' : filter === 'mine' ? "You're not going to anything yet." : 'Nothing coming up.',
        marketplace: filter === 'mine' ? "You haven't listed anything yet." : 'No listings yet.',
      }[section];

  return (
    <SafeAreaView style={s.container} edges={['top', 'bottom']}>
      <Header
        title="Community"
        onBack={() => navigation.goBack()}
        right={
          <TouchableOpacity onPress={create} accessibilityLabel="Create" hitSlop={10}>
            <Ionicons name="add-circle-outline" size={26} color={colors.textPrimary} />
          </TouchableOpacity>
        }
      />
      <View style={{ paddingHorizontal: 16, paddingTop: 12, gap: 8 }}>
        <Chips options={SECTIONS} value={section} onChange={changeSection} />
        <TextInput
          style={s.input}
          placeholder={`Search ${section}`}
          placeholderTextColor={colors.textFaint}
          value={query}
          onChangeText={setQuery}
          accessibilityLabel={`Search ${section}`}
          returnKeyType="search"
        />
        <Chips options={FILTERS[section]} value={filter} onChange={setFilter} />
        {section === 'marketplace' && (
          <>
            {filter === 'browse' && (
              <Chips options={['All', ...marketplaceApi.LISTING_CATEGORIES]} value={category} onChange={setCategory} />
            )}
            <Chips options={marketplaceApi.LISTING_SORTS} value={sort} onChange={setSort} />
          </>
        )}
      </View>
      <FlatList
        data={items}
        keyExtractor={(i) => i._id}
        renderItem={renderItem}
        contentContainerStyle={{ padding: 16 }}
        refreshControl={<RefreshControl refreshing={loading && items.length > 0} onRefresh={refresh} tintColor={colors.accent} />}
        ListEmptyComponent={
          loading ? null : error ? (
            <Empty icon="cloud-offline-outline" text={error} action={<Button label="Try again" onPress={refresh} />} />
          ) : (
            <Empty
              icon={section === 'events' ? 'calendar-outline' : section === 'groups' ? 'people-outline' : 'pricetag-outline'}
              text={emptyText}
              action={!q && <Button label={section === 'marketplace' ? 'Sell something' : 'Create'} onPress={create} />}
            />
          )
        }
      />
    </SafeAreaView>
  );
}
