import React, { memo } from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ROUTES } from '../../navigation/routes.constants';
import { styles } from './ReelsScreen.styles';

/* ======================================================
   HEADER COMPONENT
====================================================== */
const ReelsHeader = memo(() => {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation();

  // A tab (bottom bar) has nowhere to go back to; a pushed screen does.
  const isTab = navigation.getState?.()?.type === 'tab';

  const handleCreateReel = () => {
    navigation.navigate(ROUTES.UPLOAD_REEL);
  };

  return (
    <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
      <View style={styles.headerContent}>
        {isTab ? (
          <View style={styles.backButton} />
        ) : (
          <TouchableOpacity
            style={styles.backButton}
            onPress={() => navigation.goBack()}
            activeOpacity={0.7}
            accessibilityLabel="Back"
          >
            <Ionicons name="chevron-back" size={26} color="#fff" />
          </TouchableOpacity>
        )}

        <Text style={styles.headerTitle}>Reels</Text>

        <TouchableOpacity
          style={styles.cameraButton}
          onPress={handleCreateReel}
          activeOpacity={0.7}
        >
          <Ionicons name="camera-outline" size={24} color="#fff" />
        </TouchableOpacity>
      </View>
    </View>
  );
});

export default ReelsHeader;
