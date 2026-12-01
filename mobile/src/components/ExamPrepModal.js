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
import { getPalette } from '../constants/config';
import { apiRequest } from '../utils/formatters';
import FormattedAIMessage from './FormattedAIMessage';

export default function ExamPrepModal({
  visible,
  onClose,
  isDark,
  apiUrl,
  user,
  activeDiscipline,
  onInsertToChat,
}) {
  const palette = getPalette(isDark);
  const [examTab, setExamTab] = useState('pyq');
  const [topic, setTopic] = useState('Engineering Mechanics');
  const [university, setUniversity] = useState('BPUT / GATE');
  const [semester, setSemester] = useState('5');
  const [loading, setLoading] = useState(false);
  const [examResult, setExamResult] = useState(null);

  const handleGenerate = async () => {
    if (!topic.trim()) {
      Alert.alert('Missing Topic', 'Enter a subject or engineering topic.');
      return;
    }
    setLoading(true);
    setExamResult(null);
    try {
      let endpoint = '/api/exam/pyq';
      let payload = {
        discipline: activeDiscipline.id,
        university: university.trim() || 'Technical University',
        semester: Number.parseInt(semester, 10) || 5,
        subject: topic.trim(),
      };
      if (examTab === 'quiz') {
        endpoint = '/api/exam/quiz';
        payload = { discipline: activeDiscipline.id, topic: topic.trim(), num_questions: 5 };
      } else if (examTab === 'flashcards') {
        endpoint = '/api/exam/flashcards';
        payload = { discipline: activeDiscipline.id, topic: topic.trim() };
      }

      const headers = { 'Content-Type': 'application/json' };
      if (user?.token) {
        headers.Authorization = `Bearer ${user.token}`;
      }
      const data = await apiRequest(`${apiUrl}${endpoint}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      }, 60000);
      setExamResult(data.pyq_content || data.quiz_content || data.flashcards_content || '');
    } catch (err) {
      Alert.alert('Exam Prep Error', err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.sheetBackdrop}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onClose} />
        <View style={[styles.sheetCard, { backgroundColor: palette.surface, maxHeight: '85%' }]}>
          <View style={styles.sheetHandle} />
          <Text style={[styles.sheetTitle, { color: palette.text }]}>Exam Prep Suite</Text>
          <Text style={[styles.sheetDesc, { color: palette.textSecondary }]}>
            {activeDiscipline.name} • PYQs, MCQs & Revision Flashcards
          </Text>

          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>
            {[
              { id: 'pyq', label: 'PYQ Papers' },
              { id: 'quiz', label: 'MCQ Quiz' },
              { id: 'flashcards', label: 'Flashcards' },
            ].map((tab) => {
              const active = examTab === tab.id;
              return (
                <TouchableOpacity
                  key={tab.id}
                  style={[styles.chip, { backgroundColor: active ? palette.primary : palette.surfaceAlt }]}
                  onPress={() => {
                    setExamTab(tab.id);
                    setExamResult(null);
                  }}
                >
                  <Text style={[styles.chipText, { color: active ? palette.primaryText : palette.textSecondary }]}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TextInput
            style={[styles.input, { backgroundColor: palette.surfaceAlt, color: palette.text, borderColor: palette.border }]}
            placeholder="Topic / Subject (e.g. Thermodynamics, Data Structures)"
            placeholderTextColor={palette.textMuted}
            value={topic}
            onChangeText={setTopic}
          />

          {examTab === 'pyq' && (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <TextInput
                style={[styles.input, { flex: 2, backgroundColor: palette.surfaceAlt, color: palette.text, borderColor: palette.border }]}
                placeholder="University"
                placeholderTextColor={palette.textMuted}
                value={university}
                onChangeText={setUniversity}
              />
              <TextInput
                style={[styles.input, { flex: 1, backgroundColor: palette.surfaceAlt, color: palette.text, borderColor: palette.border }]}
                placeholder="Sem"
                placeholderTextColor={palette.textMuted}
                value={semester}
                onChangeText={setSemester}
                keyboardType="number-pad"
              />
            </View>
          )}

          <TouchableOpacity
            style={[styles.primaryBtn, { backgroundColor: palette.primary }]}
            onPress={handleGenerate}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator color={palette.primaryText} />
            ) : (
              <Text style={[styles.primaryBtnText, { color: palette.primaryText }]}>Generate Materials</Text>
            )}
          </TouchableOpacity>

          {examResult && (
            <View style={[styles.previewBox, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}>
              <ScrollView style={{ maxHeight: 260 }}>
                <FormattedAIMessage content={examResult} isDark={isDark} textStyle={styles.previewText} />
              </ScrollView>
              <TouchableOpacity
                style={[styles.chip, { backgroundColor: palette.accent, marginTop: 10, alignSelf: 'flex-start' }]}
                onPress={() => {
                  onClose();
                  onInsertToChat(`[EXAM PREP: ${examTab.toUpperCase()} — ${topic}]\n${examResult}`);
                }}
              >
                <Text style={{ color: '#ffffff', fontSize: 12, fontWeight: '700' }}>Insert into Chat</Text>
              </TouchableOpacity>
            </View>
          )}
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
  chip: { paddingVertical: 7, paddingHorizontal: 13, borderRadius: 16 },
  chipText: { fontSize: 12, fontWeight: '600' },
  input: { height: 46, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, fontSize: 14, marginBottom: 10 },
  primaryBtn: { height: 46, borderRadius: 23, justifyContent: 'center', alignItems: 'center' },
  primaryBtnText: { fontSize: 15, fontWeight: '700' },
  previewBox: { marginTop: 14, padding: 12, borderRadius: 14, borderWidth: 1 },
  previewText: { fontSize: 14, lineHeight: 21 },
});
