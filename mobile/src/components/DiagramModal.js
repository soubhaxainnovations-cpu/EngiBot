import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { DIAGRAM_STYLES, getPalette } from '../constants/config';
import { apiRequest, getAuthHeaders } from '../utils/formatters';

const IMAGE_SIZE_PRESETS = {
  square: { standard: [768, 768], hd: [1080, 1080], uhd: [1440, 1440] },
  landscape: { standard: [1024, 576], hd: [1408, 792], uhd: [1920, 1080] },
  portrait: { standard: [576, 1024], hd: [792, 1408], uhd: [1080, 1920] },
  cad: { standard: [1200, 800], hd: [1400, 900], uhd: [1920, 1200] },
};

const ASPECT_OPTIONS = [
  { id: 'landscape', label: '16:9 Wide' },
  { id: 'square', label: '1:1 Square' },
  { id: 'portrait', label: '9:16 Tall' },
  { id: 'cad', label: 'CAD Sheet' },
];

const SIZE_OPTIONS = [
  { id: 'standard', label: 'Standard' },
  { id: 'hd', label: 'HD' },
  { id: 'uhd', label: 'Full HD' },
];

export default function DiagramModal({
  visible,
  onClose,
  isDark,
  apiUrl,
  activeDiscipline,
  selectedModel,
  user,
  currentConversationId,
  onDiagramGenerated,
}) {
  const palette = getPalette(isDark);
  const [prompt, setPrompt] = useState('Microservices architecture with API Gateway, Redis cache, and PostgreSQL cluster');
  const [style, setStyle] = useState('schematic');
  const [aspectRatio, setAspectRatio] = useState('landscape');
  const [sizePreset, setSizePreset] = useState('hd');
  const [loading, setLoading] = useState(false);

  const [targetWidth, targetHeight] = IMAGE_SIZE_PRESETS[aspectRatio]?.[sizePreset] || [1408, 792];

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      Alert.alert('Missing Prompt', 'Describe the engineering schematic or diagram to generate.');
      return;
    }
    setLoading(true);
    try {
      const data = await apiRequest(`${apiUrl}/api/image/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(user ? getAuthHeaders(user) : {}),
        },
        body: JSON.stringify({
          prompt: prompt.trim(),
          style,
          discipline: activeDiscipline.id,
          width: targetWidth,
          height: targetHeight,
          research_model: selectedModel,
          user_id: user?.id,
          conversation_id: currentConversationId,
        }),
      }, 60000);

      const dossier = data.research_dossier || {};
      const components = dossier.components || [];
      const compsMd = components
        .slice(0, 4)
        .map((c) => `- **${c.name}** (\`${c.symbol || 'Part'}\`): ${c.spec}`)
        .join('\n');

      const outW = data.width || targetWidth;
      const outH = data.height || targetHeight;
      const summary =
        `### ${dossier.title || 'Generated Engineering Schematic'}\n` +
        `**Prompt:** ${prompt.trim()}\n` +
        `**Style:** ${style.toUpperCase()} • **Size:** ${outW}×${outH} px • **Discipline:** ${activeDiscipline.name}` +
        (data.standard_cited ? ` • **Standard:** \`${data.standard_cited}\`` : '') +
        (compsMd ? `\n\n**Components & Specs:**\n${compsMd}` : '');

      onClose();
      onDiagramGenerated({
        role: 'ai',
        content: summary,
        model_used: data.researched_by || 'AI CAD Engine',
        attachment_url: data.image_url,
        attachment_type: 'image',
        file_name: data.file_name,
        attachment_width: outW,
        attachment_height: outH,
      });
    } catch (err) {
      Alert.alert('Diagram Error', err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.sheetBackdrop}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onClose} />
        <View style={[styles.sheetCard, { backgroundColor: palette.surface }]}>
          <View style={styles.sheetHandle} />
          <Text style={[styles.sheetTitle, { color: palette.text }]}>AI CAD Schematic Studio</Text>
          <Text style={[styles.sheetDesc, { color: palette.textSecondary }]}>
            Generates technical diagrams and component blueprints for {activeDiscipline.short}.
          </Text>

          <TextInput
            style={[
              styles.input,
              { backgroundColor: palette.surfaceAlt, color: palette.text, borderColor: palette.border },
            ]}
            placeholder="Describe schematic (e.g. Buck converter circuit or Truss bridge)"
            placeholderTextColor={palette.textMuted}
            value={prompt}
            onChangeText={setPrompt}
            multiline
          />

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {DIAGRAM_STYLES.map((s) => {
                const active = style === s.id;
                return (
                  <TouchableOpacity
                    key={s.id}
                    style={[styles.chip, { backgroundColor: active ? palette.primary : palette.surfaceAlt }]}
                    onPress={() => setStyle(s.id)}
                  >
                    <Text style={[styles.chipText, { color: active ? palette.primaryText : palette.textSecondary }]}>
                      {s.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>

          <Text style={[styles.sizeLabel, { color: palette.textSecondary }]}>
            Aspect Ratio &amp; Size ({targetWidth} × {targetHeight} px)
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {ASPECT_OPTIONS.map((ar) => {
                const active = aspectRatio === ar.id;
                return (
                  <TouchableOpacity
                    key={ar.id}
                    style={[styles.chip, { backgroundColor: active ? palette.primary : palette.surfaceAlt }]}
                    onPress={() => setAspectRatio(ar.id)}
                  >
                    <Text style={[styles.chipText, { color: active ? palette.primaryText : palette.textSecondary }]}>
                      {ar.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {SIZE_OPTIONS.map((sz) => {
                const active = sizePreset === sz.id;
                return (
                  <TouchableOpacity
                    key={sz.id}
                    style={[styles.chip, { backgroundColor: active ? palette.primary : palette.surfaceAlt }]}
                    onPress={() => setSizePreset(sz.id)}
                  >
                    <Text style={[styles.chipText, { color: active ? palette.primaryText : palette.textSecondary }]}>
                      {sz.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>

          <TouchableOpacity
            style={[styles.primaryBtn, { backgroundColor: palette.primary }]}
            onPress={handleGenerate}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color={palette.primaryText} />
            ) : (
              <Text style={[styles.primaryBtnText, { color: palette.primaryText }]}>Render Blueprint</Text>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.52)', justifyContent: 'flex-end' },
  sheetCard: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, paddingBottom: Platform.OS === 'ios' ? 32 : 22 },
  sheetHandle: { width: 38, height: 4, borderRadius: 2, backgroundColor: '#6b7280', alignSelf: 'center', marginBottom: 14 },
  sheetTitle: { fontSize: 18, fontWeight: '700', marginBottom: 4 },
  sheetDesc: { fontSize: 12.5, marginBottom: 12 },
  sizeLabel: { fontSize: 12, fontWeight: '600', marginBottom: 6 },
  input: { minHeight: 72, maxHeight: 120, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 14, marginBottom: 12, textAlignVertical: 'top' },
  chip: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 16 },
  chipText: { fontSize: 12, fontWeight: '600' },
  primaryBtn: { height: 46, borderRadius: 23, justifyContent: 'center', alignItems: 'center' },
  primaryBtnText: { fontSize: 15, fontWeight: '700' },
});
