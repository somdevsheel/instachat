import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Video, ResizeMode } from 'expo-av';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useDispatch } from 'react-redux';
import colors from '../../theme/colors';
import { uploadReelWithPresign } from '@instachat/shared/src/api/reels.api';
import { ROUTES } from '../../navigation/routes.constants';
import { fetchReels } from '@instachat/shared/src/redux/slices/reelSlice';
import logger from '@instachat/shared/src/utils/logger';
import { styles } from './UploadScreen.styles';


const UploadScreen = () => {
  const navigation = useNavigation();
  const dispatch = useDispatch();
  const insets = useSafeAreaInsets();

  const [videoUri, setVideoUri] = useState(null);
  const [videoDuration, setVideoDuration] = useState(0);
  const [caption, setCaption] = useState('');
  const [loading, setLoading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);

  /* ============================
     PICK VIDEO FROM GALLERY
  ============================ */
  const pickVideo = async () => {
    try {
      const { status } =
        await ImagePicker.requestMediaLibraryPermissionsAsync();

      if (status !== 'granted') {
        Alert.alert(
          'Permission Denied',
          'We need access to your gallery to upload videos.'
        );
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['videos'], // ✅ New expo-image-picker API
        allowsEditing: true,
        quality: 1,
        videoMaxDuration: 60, // Max 60 seconds for reels
      });

      logger.debug('📹 ImagePicker result:', result);

      if (!result.canceled && result.assets?.length > 0) {
        const asset = result.assets[0];

        // Validate video (check type or mimeType)
        const isVideo =
          asset.type === 'video' ||
          asset.mimeType?.startsWith('video') ||
          asset.uri?.match(/\.(mp4|mov|mkv|avi)$/i);

        if (!isVideo) {
          Alert.alert('Invalid file', 'Please select a video file.');
          return;
        }

        // Check duration (max 60 seconds) - duration is in milliseconds
        if (asset.duration && asset.duration > 60000) {
          Alert.alert(
            'Video too long',
            'Reels can be up to 60 seconds. Please select a shorter video.'
          );
          return;
        }

        setVideoUri(asset.uri);
        setVideoDuration(asset.duration ? asset.duration / 1000 : 0);
        logger.debug('✅ Video selected:', asset.uri);
      }
    } catch (error) {
      logger.error('❌ pickVideo error:', error);
      Alert.alert('Error', 'Failed to open gallery. Please try again.');
    }
  };

  /* ============================
     RECORD VIDEO
  ============================ */
  const recordVideo = async () => {
    try {
      const { status } =
        await ImagePicker.requestCameraPermissionsAsync();

      if (status !== 'granted') {
        Alert.alert(
          'Permission Denied',
          'We need camera access to record videos.'
        );
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['videos'], // ✅ New expo-image-picker API
        allowsEditing: true,
        quality: 1,
        videoMaxDuration: 60,
      });

      logger.debug('📹 Camera result:', result);

      if (!result.canceled && result.assets?.length > 0) {
        const asset = result.assets[0];
        setVideoUri(asset.uri);
        setVideoDuration(asset.duration ? asset.duration / 1000 : 0);
        logger.debug('✅ Video recorded:', asset.uri);
      }
    } catch (error) {
      logger.error('❌ recordVideo error:', error);
      Alert.alert('Error', 'Failed to open camera. Please try again.');
    }
  };

  /* ============================
     UPLOAD REEL
  ============================ */
  const handleUpload = async () => {
    if (!videoUri) {
      Alert.alert('Error', 'Please select a video first');
      return;
    }

    setLoading(true);
    setUploadProgress(0);

    try {
      // Simulate progress (actual progress would need XHR)
      const progressInterval = setInterval(() => {
        setUploadProgress((prev) => {
          if (prev >= 90) {
            clearInterval(progressInterval);
            return 90;
          }
          return prev + 10;
        });
      }, 500);

      const uploadedReel = await uploadReelWithPresign(videoUri, caption, videoDuration);

      clearInterval(progressInterval);
      setUploadProgress(100);

      logger.debug('✅ Reel uploaded successfully:', uploadedReel);

      Alert.alert('Success', 'Reel uploaded successfully!', [
        {
          text: 'OK',
          onPress: async () => {
            // Reset form
            setVideoUri(null);
            setCaption('');
            setVideoDuration(0);

            // Refresh reels list to include the new reel
            await dispatch(fetchReels({ page: 1, refresh: true }));

            // Navigate back to Reels tab
            navigation.navigate(ROUTES.MAIN_TAB, {
              screen: ROUTES.REELS,
            });
          },
        },
      ]);
    } catch (error) {
      logger.error('Upload error:', error);
      Alert.alert(
        'Upload Failed',
        error?.response?.data?.message ||
          error.message ||
          'Could not upload video. Please try again.'
      );
    } finally {
      setLoading(false);
      setUploadProgress(0);
    }
  };

  /* ============================
     CLEAR VIDEO
  ============================ */
  const clearVideo = () => {
    setVideoUri(null);
    setVideoDuration(0);
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 20 },
        ]}
        showsVerticalScrollIndicator={false}
      >
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={() => navigation.goBack()}
            style={styles.backButton}
          >
            <Ionicons name="close" size={28} color={colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>New Reel</Text>
          <View style={{ width: 28 }} />
        </View>

        {/* Video Preview / Select */}
        {videoUri ? (
          <View style={styles.previewContainer}>
            <Video
              source={{ uri: videoUri }}
              style={styles.video}
              useNativeControls
              resizeMode={ResizeMode.CONTAIN}
              isLooping
            />
            <TouchableOpacity style={styles.removeBtn} onPress={clearVideo}>
              <Ionicons name="close-circle" size={32} color="#fff" />
            </TouchableOpacity>
            {videoDuration > 0 && (
              <View style={styles.durationBadge}>
                <Text style={styles.durationText}>
                  {Math.round(videoDuration)}s
                </Text>
              </View>
            )}
          </View>
        ) : (
          <View style={styles.selectContainer}>
            <TouchableOpacity style={styles.selectOption} onPress={pickVideo}>
              <View style={styles.selectIconContainer}>
                <Ionicons
                  name="images-outline"
                  size={40}
                  color={colors.primary}
                />
              </View>
              <Text style={styles.selectText}>Choose from Gallery</Text>
            </TouchableOpacity>

            <View style={styles.divider}>
              <View style={styles.dividerLine} />
              <Text style={styles.dividerText}>OR</Text>
              <View style={styles.dividerLine} />
            </View>

            <TouchableOpacity style={styles.selectOption} onPress={recordVideo}>
              <View style={styles.selectIconContainer}>
                <Ionicons
                  name="videocam-outline"
                  size={40}
                  color={colors.primary}
                />
              </View>
              <Text style={styles.selectText}>Record Video</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Caption Input */}
        <View style={styles.captionContainer}>
          <Text style={styles.captionLabel}>Caption</Text>
          <TextInput
            style={styles.captionInput}
            placeholder="Write a caption..."
            placeholderTextColor={colors.textSecondary}
            value={caption}
            onChangeText={setCaption}
            multiline
            maxLength={2200}
          />
          <Text style={styles.charCount}>{caption.length}/2200</Text>
        </View>

        {/* Upload Progress */}
        {loading && (
          <View style={styles.progressContainer}>
            <View style={styles.progressBar}>
              <View
                style={[styles.progressFill, { width: `${uploadProgress}%` }]}
              />
            </View>
            <Text style={styles.progressText}>Uploading... {uploadProgress}%</Text>
          </View>
        )}

        {/* Upload Button */}
        <TouchableOpacity
          style={[
            styles.uploadButton,
            (!videoUri || loading) && styles.uploadButtonDisabled,
          ]}
          onPress={handleUpload}
          disabled={!videoUri || loading}
          activeOpacity={0.8}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Ionicons name="cloud-upload-outline" size={22} color="#fff" />
              <Text style={styles.uploadButtonText}>Share Reel</Text>
            </>
          )}
        </TouchableOpacity>

        {/* Tips */}
        <View style={styles.tipsContainer}>
          <Text style={styles.tipsTitle}>Tips for great Reels:</Text>
          <Text style={styles.tipItem}>• Keep it under 60 seconds</Text>
          <Text style={styles.tipItem}>• Use good lighting</Text>
          <Text style={styles.tipItem}>• Film vertically (9:16)</Text>
          <Text style={styles.tipItem}>• Add an engaging caption</Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
};



export default UploadScreen;
