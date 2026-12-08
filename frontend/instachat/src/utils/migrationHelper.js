/**
 * migrationHelper.js
 * 
 * Run this ONCE after updating to fix device ID inconsistencies.
 * This will ensure the device is properly registered with the server.
 * 
 * Usage: Import and call migrateDeviceId() in your App.js after login
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import api from '@instachat/shared/src/services/api';
import { getOrCreateKeyPair, getIdentityPublicKey } from './crypto/keyGeneration';
import logger from '@instachat/shared/src/utils/logger';

const DEVICE_ID_KEY = 'device_id';
const MIGRATION_DONE_KEY = 'device_id_migration_v2';

/**
 * Generate proper UUID v4
 */
const generateUUID = () => {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

/**
 * Migrate device ID from AsyncStorage to SecureStore (if needed)
 * and ensure consistent format
 */
export const migrateDeviceId = async () => {
  try {
    // Check if migration already done
    const migrationDone = await AsyncStorage.getItem(MIGRATION_DONE_KEY);
    if (migrationDone === 'true') {
      logger.debug('✅ Device ID migration already completed');
      return;
    }

    logger.debug('🔄 Starting device ID migration...');

    // Check both storage locations
    const asyncId = await AsyncStorage.getItem(DEVICE_ID_KEY);
    const secureId = await SecureStore.getItemAsync(DEVICE_ID_KEY);

    logger.debug('📊 Current state:');
    logger.debug('   AsyncStorage ID:', asyncId || '(none)');
    logger.debug('   SecureStore ID:', secureId || '(none)');

    let finalDeviceId;

    if (secureId && secureId.length === 36) {
      // SecureStore has valid UUID - use it
      finalDeviceId = secureId;
      logger.debug('✅ Using existing SecureStore ID');
    } else if (asyncId && asyncId.length === 36) {
      // AsyncStorage has valid UUID - migrate it
      finalDeviceId = asyncId;
      await SecureStore.setItemAsync(DEVICE_ID_KEY, finalDeviceId);
      logger.debug('✅ Migrated AsyncStorage ID to SecureStore');
    } else {
      // No valid ID - generate new one
      finalDeviceId = generateUUID();
      await SecureStore.setItemAsync(DEVICE_ID_KEY, finalDeviceId);
      logger.debug('✅ Generated new device ID:', finalDeviceId);
    }

    // Clean up AsyncStorage (optional, for consistency)
    if (asyncId) {
      await AsyncStorage.removeItem(DEVICE_ID_KEY);
      logger.debug('🧹 Cleaned up AsyncStorage');
    }

    // Re-register device with server
    logger.debug('📤 Re-registering device with server...');
    
    await getOrCreateKeyPair();
    const publicKey = await getIdentityPublicKey();

    await api.post('/keys', {
      identityPublicKey: publicKey,
      deviceId: finalDeviceId,
    });

    logger.debug('✅ Device re-registered successfully');

    // Mark migration as done
    await AsyncStorage.setItem(MIGRATION_DONE_KEY, 'true');
    logger.debug('✅ Migration complete!');

    return finalDeviceId;
  } catch (error) {
    logger.error('❌ Migration failed:', error.message);
    throw error;
  }
};

/**
 * Debug helper: Show all device IDs
 */
export const debugDeviceIds = async () => {
  const asyncId = await AsyncStorage.getItem(DEVICE_ID_KEY);
  const secureId = await SecureStore.getItemAsync(DEVICE_ID_KEY);
  
  logger.debug('═══════════════════════════════════');
  logger.debug('🔍 DEVICE ID DEBUG INFO');
  logger.debug('═══════════════════════════════════');
  logger.debug('AsyncStorage:', asyncId || '(empty)');
  logger.debug('  Length:', asyncId?.length || 0);
  logger.debug('SecureStore:', secureId || '(empty)');
  logger.debug('  Length:', secureId?.length || 0);
  logger.debug('Match:', asyncId === secureId ? '✅ YES' : '❌ NO');
  logger.debug('═══════════════════════════════════');
  
  return { asyncId, secureId };
};

/**
 * Force reset (USE WITH EXTREME CAUTION)
 * This will make ALL old messages unreadable!
 */
export const forceResetDeviceId = async () => {
  logger.warn('⚠️ FORCE RESETTING DEVICE ID - OLD MESSAGES WILL BE UNREADABLE!');
  
  const newId = generateUUID();
  
  await AsyncStorage.removeItem(DEVICE_ID_KEY);
  await SecureStore.setItemAsync(DEVICE_ID_KEY, newId);
  await AsyncStorage.removeItem(MIGRATION_DONE_KEY);
  
  logger.debug('🔑 New device ID:', newId);
  
  return newId;
};
