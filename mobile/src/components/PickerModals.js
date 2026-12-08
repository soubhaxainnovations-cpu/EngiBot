import React, { useState } from 'react';
import {
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DISCIPLINES, MODEL_OPTIONS, getPalette } from '../constants/config';
import { classifyApiKeyProvider } from '../utils/formatters';

export function ModelPickerModal({
  visible,
  onClose,
  isDark,
  selectedModel,
  onSelectModel,
  gemmaApiKey = '',
  onChangeGemmaApiKey,
}) {
  const palette = getPalette(isDark);
  const [showKey, setShowKey] = useState(false);
  const keyStatus = classifyApiKeyProvider(gemmaApiKey);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onClose} />
        <View style={[styles.card, { backgroundColor: palette.surface }]}>
          <View style={styles.handle} />
          <Text style={[styles.title, { color: palette.text }]}>Select AI Engine</Text>
          <Text style={[styles.desc, { color: palette.textSecondary }]}>
            Choose from specialized engineering & local models. Switch anytime per query.
          </Text>

          <ScrollView style={{ maxHeight: 400 }} showsVerticalScrollIndicator={false}>
            {MODEL_OPTIONS.map((m) => {
              const isSelected = selectedModel === m.id;
              return (
                <View key={m.id}>
                  <TouchableOpacity
                    style={[
                      styles.rowItem,
                      { backgroundColor: isSelected ? palette.accentSoft : 'transparent' },
                    ]}
                    onPress={() => onSelectModel(m.id)}
                  >
                    <View style={[styles.iconCircle, { backgroundColor: palette.surfaceAlt }]}>
                      <Ionicons name={m.icon} size={20} color={m.color} />
                    </View>
                    <View style={{ flex: 1, marginLeft: 12 }}>
                      <Text style={[styles.rowName, { color: palette.text }]}>{m.name}</Text>
                      <Text style={{ color: m.color, fontSize: 11, fontWeight: '700', marginTop: 1 }}>{m.badge}</Text>
                      <Text style={{ color: palette.textSecondary, fontSize: 12, marginTop: 2 }}>{m.desc}</Text>
                    </View>
                    {isSelected && <Ionicons name="checkmark-circle" size={20} color={palette.accent} />}
                  </TouchableOpacity>
                  {m.id === 'gemma' && onChangeGemmaApiKey && (
                    <View style={[styles.keyBox, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}>
                      <View style={styles.keyHeader}>
                        <Text style={[styles.keyLabel, { color: '#0284c7' }]}>
                          Optional Gemma API Key (HF / NVIDIA / Google / OpenRouter)
                        </Text>
                        {Boolean(gemmaApiKey && gemmaApiKey.trim()) && (
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                            <TouchableOpacity onPress={() => setShowKey((prev) => !prev)}>
                              <Text style={{ color: '#0284c7', fontSize: 11.5, fontWeight: '700' }}>
                                {showKey ? 'Hide' : 'Show'}
                              </Text>
                            </TouchableOpacity>
                            <TouchableOpacity onPress={() => onChangeGemmaApiKey('')}>
                              <Text style={{ color: '#ef4444', fontSize: 11.5, fontWeight: '700' }}>Clear</Text>
                            </TouchableOpacity>
                          </View>
                        )}
                      </View>
                      <TextInput
                        value={gemmaApiKey}
                        onChangeText={onChangeGemmaApiKey}
                        placeholder="Paste hf_..., nvapi-..., AIza/AQ..., or sk-or-... key"
                        placeholderTextColor={palette.textMuted}
                        secureTextEntry={!showKey}
                        autoCapitalize="none"
                        autoCorrect={false}
                        style={[
                          styles.keyInput,
                          {
                            color: palette.text,
                            backgroundColor: palette.surface,
                            borderColor: palette.border,
                          },
                        ]}
                      />
                      {keyStatus.id !== 'empty' && (
                        <Text
                          style={{
                            color: keyStatus.valid ? '#10b981' : '#d97706',
                            fontSize: 11,
                            fontWeight: '700',
                            marginTop: 5,
                          }}
                        >
                          {keyStatus.valid
                            ? `✓ Detected: ${keyStatus.label}`
                            : '⚠ Paste a full hf_..., nvapi-..., AIza/AQ..., or sk-or-... key'}
                        </Text>
                      )}
                    </View>
                  )}
                </View>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

export function DisciplinePickerModal({ visible, onClose, isDark, activeDiscipline, onSelectDiscipline }) {
  const palette = getPalette(isDark);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onClose} />
        <View style={[styles.card, { backgroundColor: palette.surface }]}>
          <View style={styles.handle} />
          <Text style={[styles.title, { color: palette.text }]}>Engineering Discipline</Text>
          <Text style={[styles.desc, { color: palette.textSecondary }]}>
            Enforces strict branch context, formulas, and IS/ASME/IEEE standards.
          </Text>
          {DISCIPLINES.map((d) => {
            const selected = activeDiscipline.id === d.id;
            return (
              <TouchableOpacity
                key={d.id}
                style={[
                  styles.disciplineRow,
                  { backgroundColor: selected ? palette.accentSoft : 'transparent' },
                ]}
                onPress={() => onSelectDiscipline(d)}
              >
                <Ionicons name={d.icon} size={20} color={d.color || palette.text} />
                <Text style={[styles.disciplineName, { color: palette.text }]}>{d.name}</Text>
                {selected && <Ionicons name="checkmark-circle" size={20} color={palette.accent} />}
              </TouchableOpacity>
            );
          })}
        </View>
      </View>
    </Modal>
  );
}

export function ToolsSheetModal({
  visible,
  onClose,
  isDark,
  showExamPrep = true,
  onOpenCalculators,
  onOpenExamPrep,
  onOpenDiagram,
  onPickFile,
}) {
  const palette = getPalette(isDark);

  const actions = [
    {
      title: 'Deterministic Calculators',
      desc: 'Beam Bending, Cable Sizing, RLC Circuits, Sorting & Stress',
      icon: 'calculator',
      color: '#3b82f6',
      onPress: onOpenCalculators,
    },
    ...(showExamPrep
      ? [
        {
          title: 'Exam Prep Suite (PYQs & Quizzes)',
          desc: 'University PYQs, MCQ quizzes & revision flashcards',
          icon: 'school',
          color: '#f59e0b',
          onPress: onOpenExamPrep,
        },
      ]
      : []),
    {
      title: 'AI CAD Schematic Studio',
      desc: 'Generate technical drawings and system blueprints',
      icon: 'color-palette',
      color: '#8b5cf6',
      onPress: onOpenDiagram,
    },
    {
      title: 'Upload Diagram / Photo',
      desc: Platform.OS === 'web'
        ? 'Attach schematic image or document for AI inspection'
        : 'Browse file on mobile web, or use CAD Studio directly',
      icon: 'image',
      color: '#10b981',
      onPress: onPickFile,
    },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onClose} />
        <View style={[styles.card, { backgroundColor: palette.surface }]}>
          <View style={styles.handle} />
          <Text style={[styles.title, { color: palette.text }]}>Engineering Tools & Studio</Text>

          {actions.map((item, idx) => (
            <TouchableOpacity
              key={item.title}
              style={[
                styles.toolRow,
                { borderBottomColor: palette.border },
                idx === actions.length - 1 && { borderBottomWidth: 0 },
              ]}
              onPress={item.onPress}
            >
              <View style={[styles.toolIcon, { backgroundColor: item.color }]}>
                <Ionicons name={item.icon} size={21} color="#ffffff" />
              </View>
              <View style={{ flex: 1, marginLeft: 14 }}>
                <Text style={[styles.toolTitle, { color: palette.text }]}>{item.title}</Text>
                <Text style={{ color: palette.textSecondary, fontSize: 12, marginTop: 1 }}>{item.desc}</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={palette.textMuted} />
            </TouchableOpacity>
          ))}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.52)', justifyContent: 'flex-end' },
  card: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 20,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
  },
  handle: { width: 38, height: 4, borderRadius: 2, backgroundColor: '#6b7280', alignSelf: 'center', marginBottom: 14 },
  title: { fontSize: 18, fontWeight: '700', marginBottom: 4 },
  desc: { fontSize: 12.5, marginBottom: 14, lineHeight: 18 },
  rowItem: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11, paddingHorizontal: 10, borderRadius: 12, marginBottom: 4 },
  iconCircle: { width: 38, height: 38, borderRadius: 19, justifyContent: 'center', alignItems: 'center' },
  rowName: { fontSize: 14, fontWeight: '700' },
  disciplineRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 12, borderRadius: 12, marginBottom: 4 },
  disciplineName: { fontSize: 14, fontWeight: '600', marginLeft: 12, flex: 1 },
  toolRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, borderBottomWidth: 0.5 },
  toolIcon: { width: 42, height: 42, borderRadius: 21, justifyContent: 'center', alignItems: 'center' },
  toolTitle: { fontSize: 15, fontWeight: '700' },
  keyBox: {
    marginLeft: 10,
    marginRight: 10,
    marginBottom: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  keyHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  keyLabel: { fontSize: 11.5, fontWeight: '700', flex: 1, marginRight: 8 },
  keyInput: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7, fontSize: 12.5 },
});
