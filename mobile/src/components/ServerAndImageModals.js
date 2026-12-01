import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  DEFAULT_API_URL,
  EMULATOR_API_URL,
  LOCALHOST_API_URL,
  LOCAL_WIFI_URL,
  getPalette,
} from '../constants/config';
import { apiRequest } from '../utils/formatters';
import { copyOrShareText } from '../utils/share';

export function ServerSettingsModal({
  visible,
  onClose,
  isDark,
  customApiUrl,
  setCustomApiUrl,
  onSave,
}) {
  const palette = getPalette(isDark);
  const [testing, setTesting] = useState(false);
  const [probeResult, setProbeResult] = useState(null);

  const handleTest = async () => {
    const cleanUrl = customApiUrl.trim().replace(/\/$/, '');
    if (!cleanUrl) return;
    setTesting(true);
    setProbeResult(null);
    const started = Date.now();
    try {
      const data = await apiRequest(`${cleanUrl}/api/health`, {}, 8000);
      const ms = Date.now() - started;
      setProbeResult({
        ok: true,
        text: `Connected (${ms}ms) • DB: ${data.database_engine || 'postgresql'}`,
      });
    } catch (err) {
      setProbeResult({
        ok: false,
        text: err.message || 'Server unreachable',
      });
    } finally {
      setTesting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalBackdrop}>
        <View style={[styles.modalBox, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <Text style={[styles.modalHeader, { color: palette.text }]}>Server Connection</Text>
          <Text style={[styles.modalSub, { color: palette.textSecondary }]}>
            Select or enter backend API URL:
          </Text>

          <TextInput
            style={[
              styles.input,
              { backgroundColor: palette.surfaceAlt, color: palette.text, borderColor: palette.border },
            ]}
            value={customApiUrl}
            onChangeText={(v) => {
              setCustomApiUrl(v);
              setProbeResult(null);
            }}
            autoCapitalize="none"
            autoCorrect={false}
          />

          <View style={styles.presetChipWrap}>
            {(typeof __DEV__ !== 'undefined' && __DEV__
              ? [
                  { label: 'Cloud (Render)', url: DEFAULT_API_URL },
                  { label: 'PC Wi-Fi', url: LOCAL_WIFI_URL },
                  { label: 'Emulator', url: EMULATOR_API_URL },
                  { label: 'Localhost', url: LOCALHOST_API_URL },
                ]
              : [
                  { label: 'Cloud (Default)', url: DEFAULT_API_URL },
                ]
            ).map((p) => (
              <TouchableOpacity
                key={p.label}
                style={[styles.chip, { backgroundColor: palette.surfaceAlt }]}
                onPress={() => {
                  setCustomApiUrl(p.url);
                  setProbeResult(null);
                }}
              >
                <Text style={[styles.chipText, { color: palette.text }]}>{p.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {probeResult && (
            <View
              style={[
                styles.probeBanner,
                { backgroundColor: probeResult.ok ? palette.successSoft : palette.dangerSoft },
              ]}
            >
              <Ionicons
                name={probeResult.ok ? 'checkmark-circle' : 'alert-circle'}
                size={16}
                color={probeResult.ok ? palette.success : palette.danger}
              />
              <Text style={{ fontSize: 12, flex: 1, color: probeResult.ok ? palette.success : palette.danger }}>
                {probeResult.text}
              </Text>
            </View>
          )}

          <View style={styles.modalBtnRow}>
            <TouchableOpacity style={styles.secondaryBtn} onPress={handleTest} disabled={testing}>
              {testing ? (
                <ActivityIndicator size="small" color={palette.accent} />
              ) : (
                <Text style={{ color: palette.accent, fontWeight: '600' }}>Test</Text>
              )}
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryBtn} onPress={onClose}>
              <Text style={{ color: palette.textSecondary }}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity style={[styles.primaryBtn, { backgroundColor: palette.primary }]} onPress={onSave}>
              <Text style={{ color: palette.primaryText, fontWeight: '700' }}>Save</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function ImagePreviewModal({ image, onClose }) {
  if (!image) return null;

  return (
    <Modal visible={Boolean(image)} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.imageBackdrop}>
        <View style={styles.imageTopBar}>
          <Text style={styles.imageTitle} numberOfLines={1}>
            {image.fileName || 'Engineering Diagram'}
          </Text>
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'center' }}>
            <TouchableOpacity
              onPress={() => copyOrShareText(image.uri, image.fileName || 'EngiBot Schematic').catch(() => {})}
            >
              <Ionicons name="share-outline" size={22} color="#ffffff" />
            </TouchableOpacity>
            <TouchableOpacity onPress={onClose}>
              <Ionicons name="close" size={26} color="#ffffff" />
            </TouchableOpacity>
          </View>
        </View>
        <Image source={{ uri: image.uri }} style={styles.fullImage} resizeMode="contain" />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalBox: { width: '100%', maxWidth: 420, borderRadius: 20, padding: 20, borderWidth: 1 },
  modalHeader: { fontSize: 18, fontWeight: '700', marginBottom: 6 },
  modalSub: { fontSize: 13, marginBottom: 14 },
  input: { height: 46, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, fontSize: 14, marginBottom: 12 },
  presetChipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  chip: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 16 },
  chipText: { fontSize: 12, fontWeight: '600' },
  probeBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10, marginBottom: 14 },
  modalBtnRow: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 10 },
  secondaryBtn: { paddingVertical: 10, paddingHorizontal: 12 },
  primaryBtn: { paddingVertical: 10, paddingHorizontal: 20, borderRadius: 20 },
  imageBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.94)', justifyContent: 'center', padding: 16 },
  imageTopBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: Platform.OS === 'ios' ? 40 : 16, paddingBottom: 12 },
  imageTitle: { color: '#ffffff', fontSize: 14, fontWeight: '600', flex: 1, marginRight: 12 },
  fullImage: { width: '100%', flex: 1 },
});
