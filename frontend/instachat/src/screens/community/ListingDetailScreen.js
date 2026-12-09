/**
 * A marketplace listing: photos, price, details, seller. Buyers message
 * the seller (the listing is attached); the seller edits, marks it sold
 * or deletes it.
 */
import React, { useCallback, useState } from 'react';
import { View, Text, Image, ScrollView, Alert, TextInput, Dimensions, ActivityIndicator, TouchableOpacity,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import * as marketplaceApi from '@instachat/shared/src/api/Marketplace.api';
import { ROUTES } from '../../navigation/routes.constants';
import colors from '../../theme/colors';
import { avatarSource } from '../../utils/avatar';
import { Header, Button, Empty, formatDate, s } from './common';
import usePullToRefresh from '../../hooks/usePullToRefresh';

const { width } = Dimensions.get('window');

export default function ListingDetailScreen({ navigation, route }) {
  const { listingId } = route.params;
  const [listing, setListing] = useState(null);
  const [missing, setMissing] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await marketplaceApi.getListingById(listingId);
      setListing(res.data);
    } catch {
      setMissing(true);
    }
  }, [listingId]);
  const { refreshing, onRefresh } = usePullToRefresh(load);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  if (missing || !listing) {
    return (
      <SafeAreaView style={s.container}>
        <Header title="Listing" onBack={() => navigation.goBack()} />
        {missing ? (
          <Empty icon="pricetag-outline" text="This listing isn't available." />
        ) : (
          <ActivityIndicator style={{ marginTop: 40 }} color={colors.accent} />
        )}
      </SafeAreaView>
    );
  }

  const message = async () => {
    setSending(true);
    try {
      const res = await marketplaceApi.messageSeller(listing._id, text.trim() || undefined);
      navigation.navigate(ROUTES.CHAT_DETAIL, {
        chatId: res.data.chat,
        receiverId: listing.seller?._id,
        username: listing.seller?.username,
        profilePicture: listing.seller?.profilePicture,
      });
      setText('');
    } catch (err) {
      Alert.alert("Couldn't send", err?.response?.data?.message || 'Try again.');
    } finally {
      setSending(false);
    }
  };

  const setSold = async (isSold) => {
    try {
      await marketplaceApi.setListingSold(listing._id, isSold);
      setListing((l) => ({ ...l, isSold }));
    } catch (err) {
      Alert.alert("Couldn't update", err?.response?.data?.message || 'Try again.');
    }
  };

  const remove = () =>
    Alert.alert('Delete listing', 'Delete this listing?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await marketplaceApi.deleteListing(listing._id);
            navigation.goBack();
          } catch (err) {
            Alert.alert("Couldn't delete", err?.response?.data?.message || 'Try again.');
          }
        },
      },
    ]);

  const images = listing.images || [];

  return (
    <SafeAreaView style={s.container} edges={['top', 'bottom']}>
      <Header title={listing.title} onBack={() => navigation.goBack()} />
      <ScrollView keyboardShouldPersistTaps="handled">
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.textSecondary} />}
        {images.length ? (
          <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={images.length > 1}>
            {images.map((uri, i) => (
              <Image
                key={uri}
                source={{ uri }}
                style={{ width, height: width * 0.75, backgroundColor: '#000' }}
                resizeMode="contain"
                accessibilityLabel={`Photo ${i + 1} of ${images.length}`}
              />
            ))}
          </ScrollView>
        ) : (
          <View style={{ width, height: width * 0.5, backgroundColor: colors.surfaceRaised }} />
        )}
        <View style={{ padding: 16 }}>
          <Text style={{ color: colors.accentLight, fontSize: 22, fontWeight: '800' }}>
            {marketplaceApi.formatPrice(listing.price)}
          </Text>
          <Text style={[s.cardTitle, { fontSize: 20 }]}>{listing.title}</Text>
          <Text style={s.muted}>
            {listing.category}
            {listing.location ? ` · ${listing.location}` : ''} · listed {formatDate(listing.createdAt)}
          </Text>
          {listing.isSold && (
            <View style={[s.badge, { marginTop: 8 }]}>
              <Text style={s.badgeText}>Sold</Text>
            </View>
          )}

          {listing.isMine && (
            <View style={{ flexDirection: 'row', gap: 8, marginVertical: 12, flexWrap: 'wrap' }}>
              <Button
                label="Edit"
                secondary
                onPress={() => navigation.navigate(ROUTES.COMMUNITY_FORM, { kind: 'marketplace', item: listing })}
              />
              <Button label={listing.isSold ? 'Mark available' : 'Mark as sold'} onPress={() => setSold(!listing.isSold)} />
              <Button label="Delete" danger onPress={remove} />
            </View>
          )}

          {!!listing.description && (
            <View style={[s.section, { marginTop: 12 }]}>
              <Text style={s.sectionTitle}>Details</Text>
              <Text style={s.body}>{listing.description}</Text>
            </View>
          )}

          <View style={[s.section, { marginTop: 12 }]}>
            <Text style={s.sectionTitle}>Seller</Text>
            <TouchableOpacity
              style={s.row}
              onPress={() => navigation.navigate(ROUTES.USER_PROFILE, { username: listing.seller?.username })}
            >
              <Image source={avatarSource(listing.seller?.profilePicture)} style={s.avatar} />
              <Text style={s.body}>{listing.seller?.username}</Text>
            </TouchableOpacity>
            {!listing.isMine && !listing.isSold && (
              <>
                <TextInput
                  style={[s.input, { minHeight: 60, textAlignVertical: 'top', marginTop: 8 }]}
                  placeholder={`Hi! Is "${listing.title}" still available?`}
                  placeholderTextColor={colors.textFaint}
                  value={text}
                  onChangeText={setText}
                  multiline
                  maxLength={1000}
                  accessibilityLabel="Message the seller"
                />
                <Button label={sending ? 'Sending…' : 'Message seller'} onPress={message} disabled={sending} style={{ marginTop: 8 }} />
              </>
            )}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
