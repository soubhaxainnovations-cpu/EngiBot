import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getPalette } from '../constants/config';
import { apiRequest, getAuthHeaders } from '../utils/formatters';
import { copyOrShareText } from '../utils/share';

function formatBytesShort(bytes) {
  const b = Number(bytes || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(1)} MB`;
}

export default function AccountDataModal({
  visible,
  onClose,
  isDark,
  apiUrl,
  user,
  activeDiscipline,
  mode,
  conversationsCount = 0,
  messagesCount = 0,
  onUserUpdated,
  onDataCleared,
  onAccountDeleted,
  onLogout,
}) {
  const palette = getPalette(isDark);
  const [activeTab, setActiveTab] = useState('data'); // 'profile' | 'data' | 'security'
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);
  const [summary, setSummary] = useState(null);

  const [nameInput, setNameInput] = useState('');
  const [universityInput, setUniversityInput] = useState('BPUT');
  const [semesterInput, setSemesterInput] = useState('5');
  const [expInput, setExpInput] = useState('0');
  const [allowTraining, setAllowTraining] = useState(true);
  const [saveCalcLogs, setSaveCalcLogs] = useState(true);

  const [currentPw, setCurrentPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmPw, setConfirmPw] = useState('');

  const [deletePw, setDeletePw] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState('');

  const isWork = mode === 'work' || user?.preferred_mode === 'work';
  const isAdminUser = user?.email?.toLowerCase() === 'soubhaxainnovations@gmail.com';

  const loadSummary = async () => {
    if (!user?.id || !user?.token) return;
    setLoading(true);
    try {
      const data = await apiRequest(
        `${apiUrl}/api/user/data/summary/${user.id}`,
        { headers: { ...getAuthHeaders(user) } },
        15000,
      );
      setSummary(data);
      const acct = data?.account || {};
      const priv = data?.privacy || {};
      setNameInput(acct.name || user.name || user.username || '');
      setUniversityInput(acct.university || 'BPUT');
      setSemesterInput(String(acct.semester ?? 5));
      setExpInput(String(acct.experience_years ?? 0));
      setAllowTraining(priv.allow_model_improvement !== false);
      setSaveCalcLogs(priv.save_calc_logs !== false);
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Unable to load account summary.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (visible && user?.id) {
      setNotice(null);
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      setDeletePw('');
      setDeleteConfirm('');
      setNameInput(user.name || user.username || '');
      setUniversityInput(user.university || 'BPUT');
      setSemesterInput(String(user.semester ?? 5));
      setExpInput(String(user.experience_years ?? 0));
      setAllowTraining(user.allow_model_improvement !== false);
      setSaveCalcLogs(user.save_calc_logs !== false);
      loadSummary();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const handleSaveAccount = async (overrides = null) => {
    if (!user?.id || !user?.token) return;
    const nextName = overrides?.name ?? nameInput;
    const nextUni = overrides?.university ?? universityInput;
    const nextSem = overrides?.semester ?? Number(semesterInput || 5);
    const nextExp = overrides?.experience_years ?? Number(expInput || 0);
    const nextTrain = overrides?.allow_model_improvement ?? allowTraining;
    const nextCalc = overrides?.save_calc_logs ?? saveCalcLogs;

    if (!String(nextName || '').trim()) {
      setNotice({ type: 'error', text: 'Display name cannot be empty.' });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const data = await apiRequest(
        `${apiUrl}/api/user/account`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', ...getAuthHeaders(user) },
          body: JSON.stringify({
            user_id: user.id,
            name: String(nextName).trim(),
            university: String(nextUni || '').trim() || undefined,
            semester: Math.min(12, Math.max(1, Number(nextSem) || 5)),
            experience_years: Math.min(70, Math.max(0, Number(nextExp) || 0)),
            allow_model_improvement: Boolean(nextTrain),
            save_calc_logs: Boolean(nextCalc),
          }),
        },
        15000,
      );
      setSummary(data);
      const acct = data?.account || {};
      const priv = data?.privacy || {};
      setAllowTraining(priv.allow_model_improvement !== false);
      setSaveCalcLogs(priv.save_calc_logs !== false);
      if (onUserUpdated) {
        await onUserUpdated({
          name: acct.name || nextName,
          university: acct.university || nextUni,
          semester: acct.semester ?? nextSem,
          experience_years: acct.experience_years ?? nextExp,
          allow_model_improvement: priv.allow_model_improvement !== false,
          save_calc_logs: priv.save_calc_logs !== false,
        });
      }
      setNotice({ type: 'success', text: data.message || 'Account & privacy preferences saved.' });
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Failed to save preferences.' });
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async () => {
    if (!currentPw || !newPw) {
      setNotice({ type: 'error', text: 'Enter your current and new passwords.' });
      return;
    }
    if (newPw.trim().length < 6) {
      setNotice({ type: 'error', text: 'New password must be at least 6 characters.' });
      return;
    }
    if (newPw !== confirmPw) {
      setNotice({ type: 'error', text: 'New password and confirmation do not match.' });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      const data = await apiRequest(
        `${apiUrl}/api/user/account/change-password`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getAuthHeaders(user) },
          body: JSON.stringify({
            user_id: user.id,
            current_password: currentPw,
            new_password: newPw,
          }),
        },
        15000,
      );
      setCurrentPw('');
      setNewPw('');
      setConfirmPw('');
      setNotice({ type: 'success', text: data.message || 'Password updated successfully.' });
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Could not update password.' });
    } finally {
      setSaving(false);
    }
  };

  const handleExportData = async () => {
    if (!user?.id || !user?.token) return;
    setSaving(true);
    setNotice(null);
    try {
      const data = await apiRequest(
        `${apiUrl}/api/user/data/export/${user.id}`,
        { headers: { ...getAuthHeaders(user) } },
        25000,
      );
      const jsonText = JSON.stringify(data, null, 2);
      const result = await copyOrShareText(jsonText, `engibot-my-data-${user.id}.json`);
      setNotice({
        type: 'success',
        text: result.copied
          ? 'Your JSON data archive has been copied to clipboard.'
          : 'Personal JSON data export opened for sharing/saving.',
      });
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Failed to export personal data.' });
    } finally {
      setSaving(false);
    }
  };

  const confirmClearScope = (scope, label) => {
    Alert.alert(
      label,
      'This permanently removes the selected cloud data from your EngiBot account. Continue?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Permanently',
          style: 'destructive',
          onPress: async () => {
            setSaving(true);
            setNotice(null);
            try {
              const data = await apiRequest(
                `${apiUrl}/api/user/data/clear`,
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', ...getAuthHeaders(user) },
                  body: JSON.stringify({ user_id: user.id, scope }),
                },
                20000,
              );
              setSummary(data);
              if (onDataCleared) onDataCleared(scope);
              setNotice({ type: 'success', text: data.message || 'Selected data cleared.' });
            } catch (err) {
              setNotice({ type: 'error', text: err.message || 'Failed to clear data.' });
            } finally {
              setSaving(false);
            }
          },
        },
      ],
    );
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirm.trim().toUpperCase() !== 'DELETE') {
      setNotice({ type: 'error', text: 'Type DELETE in uppercase to confirm account removal.' });
      return;
    }
    if (!deletePw.trim()) {
      setNotice({ type: 'error', text: 'Enter your account password to confirm deletion.' });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      await apiRequest(
        `${apiUrl}/api/user/account/delete`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...getAuthHeaders(user) },
          body: JSON.stringify({
            user_id: user.id,
            password: deletePw,
            confirm_text: deleteConfirm.trim(),
          }),
        },
        20000,
      );
      onClose();
      if (onAccountDeleted) await onAccountDeleted();
    } catch (err) {
      setNotice({ type: 'error', text: err.message || 'Failed to delete account.' });
    } finally {
      setSaving(false);
    }
  };

  const stats = summary?.data_summary || {};
  const acct = summary?.account || user || {};

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.backdrop}>
        <TouchableOpacity style={{ flex: 0.14 }} activeOpacity={1} onPress={onClose} />
        <View style={[styles.sheet, { backgroundColor: palette.surface }]}>
          <View style={styles.handle} />

          <View style={styles.headerRow}>
            <View style={[styles.avatar, { backgroundColor: palette.primary }]}>
              <Text style={styles.avatarText}>
                {(acct.name || acct.username || 'U').trim().charAt(0).toUpperCase()}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: palette.text }]}>Account &amp; Manage Data</Text>
              <Text style={[styles.subtitle, { color: palette.textSecondary }]} numberOfLines={1}>
                @{acct.username}
                {acct.email ? ` • ${acct.email}` : ''}
              </Text>
            </View>
            <TouchableOpacity onPress={loadSummary} style={styles.iconBtn} disabled={loading}>
              {loading ? (
                <ActivityIndicator size="small" color={palette.accent} />
              ) : (
                <Ionicons name="refresh-outline" size={20} color={palette.textSecondary} />
              )}
            </TouchableOpacity>
            <TouchableOpacity onPress={onClose} style={styles.iconBtn}>
              <Ionicons name="close" size={22} color={palette.textSecondary} />
            </TouchableOpacity>
          </View>

          <View style={[styles.tabsRow, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}>
            {[
              { id: 'data', label: 'Data Controls' },
              { id: 'profile', label: 'Profile' },
              { id: 'security', label: 'Security' },
            ].map((t) => {
              const active = activeTab === t.id;
              return (
                <TouchableOpacity
                  key={t.id}
                  style={[styles.tabPill, active && { backgroundColor: palette.primary }]}
                  onPress={() => {
                    setActiveTab(t.id);
                    setNotice(null);
                  }}
                >
                  <Text style={[styles.tabText, { color: active ? palette.primaryText : palette.textSecondary }]}>
                    {t.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {notice && (
            <View
              style={[
                styles.noticeBox,
                {
                  backgroundColor: notice.type === 'success' ? palette.successSoft : palette.dangerSoft,
                  borderColor: notice.type === 'success' ? palette.success : palette.danger,
                },
              ]}
            >
              <Ionicons
                name={notice.type === 'success' ? 'checkmark-circle' : 'alert-circle'}
                size={16}
                color={notice.type === 'success' ? palette.success : palette.danger}
              />
              <Text style={{ flex: 1, fontSize: 12.5, color: notice.type === 'success' ? palette.success : palette.danger }}>
                {notice.text}
              </Text>
            </View>
          )}

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
            {activeTab === 'data' && (
              <View style={styles.stack}>
                <View style={styles.statsGrid}>
                  <View style={[styles.statCard, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}>
                    <Text style={[styles.statVal, { color: palette.accent }]}>
                      {stats.conversations_count ?? conversationsCount}
                    </Text>
                    <Text style={[styles.statLbl, { color: palette.textSecondary }]}>Saved Chats</Text>
                  </View>
                  <View style={[styles.statCard, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}>
                    <Text style={[styles.statVal, { color: palette.accent }]}>
                      {stats.messages_count ?? messagesCount}
                    </Text>
                    <Text style={[styles.statLbl, { color: palette.textSecondary }]}>Messages</Text>
                  </View>
                  <View style={[styles.statCard, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}>
                    <Text style={[styles.statVal, { color: palette.accent }]}>
                      {stats.attachments_count ?? 0}
                    </Text>
                    <Text style={[styles.statLbl, { color: palette.textSecondary }]}>
                      Files ({formatBytesShort(stats.attachment_bytes)})
                    </Text>
                  </View>
                  <View style={[styles.statCard, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}>
                    <Text style={[styles.statVal, { color: palette.accent }]}>
                      {stats.calculation_logs_count ?? 0}
                    </Text>
                    <Text style={[styles.statLbl, { color: palette.textSecondary }]}>Calc Logs</Text>
                  </View>
                </View>

                <View style={[styles.card, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}>
                  <Text style={[styles.cardTitle, { color: palette.text }]}>Privacy Preferences</Text>

                  <View style={styles.switchRow}>
                    <View style={{ flex: 1, paddingRight: 10 }}>
                      <Text style={[styles.rowTitle, { color: palette.text }]}>Improve EngiBot for everyone</Text>
                      <Text style={[styles.rowDesc, { color: palette.textSecondary }]}>
                        Allow anonymized queries &amp; ratings in dataset exports.
                      </Text>
                    </View>
                    <Switch
                      value={allowTraining}
                      disabled={saving}
                      onValueChange={(val) => {
                        setAllowTraining(val);
                        handleSaveAccount({ allow_model_improvement: val });
                      }}
                    />
                  </View>

                  <View style={[styles.switchRow, { borderTopWidth: 1, borderTopColor: palette.border, paddingTop: 10 }]}>
                    <View style={{ flex: 1, paddingRight: 10 }}>
                      <Text style={[styles.rowTitle, { color: palette.text }]}>Save Calculation Audit Logs</Text>
                      <Text style={[styles.rowDesc, { color: palette.textSecondary }]}>
                        Record engineering calculator runs in your cloud Logs.
                      </Text>
                    </View>
                    <Switch
                      value={saveCalcLogs}
                      disabled={saving}
                      onValueChange={(val) => {
                        setSaveCalcLogs(val);
                        handleSaveAccount({ save_calc_logs: val });
                      }}
                    />
                  </View>
                </View>

                <View style={[styles.card, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}>
                  <Text style={[styles.cardTitle, { color: palette.text }]}>Portable Data Archive</Text>
                  <Text style={[styles.rowDesc, { color: palette.textSecondary, marginBottom: 10 }]}>
                    Export your profile, chats, attachments metadata, and calculation logs as JSON.
                  </Text>
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: palette.primary }]}
                    onPress={handleExportData}
                    disabled={saving}
                  >
                    <Ionicons name="download-outline" size={17} color={palette.primaryText} />
                    <Text style={[styles.primaryBtnText, { color: palette.primaryText }]}>Export My Data (JSON)</Text>
                  </TouchableOpacity>
                </View>

                <View style={[styles.card, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}>
                  <Text style={[styles.cardTitle, { color: palette.danger }]}>Clear Cloud Activity</Text>
                  <View style={styles.clearBtnsStack}>
                    <TouchableOpacity
                      style={[styles.outlineDangerBtn, { borderColor: palette.danger }]}
                      onPress={() => confirmClearScope('chats', 'Clear All Chats & Files')}
                      disabled={saving}
                    >
                      <Text style={{ color: palette.danger, fontWeight: '600', fontSize: 13 }}>
                        Clear All Chats &amp; Uploaded Files
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.outlineDangerBtn, { borderColor: palette.danger }]}
                      onPress={() => confirmClearScope('calc_logs', 'Clear Calculation Audit Logs')}
                      disabled={saving}
                    >
                      <Text style={{ color: palette.danger, fontWeight: '600', fontSize: 13 }}>
                        Clear Calculation Audit Logs
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.dangerBtn, { backgroundColor: palette.danger }]}
                      onPress={() => confirmClearScope('all_activity', 'Clear All Cloud Activity')}
                      disabled={saving}
                    >
                      <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 13 }}>
                        Clear All Activity History
                      </Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            )}

            {activeTab === 'profile' && (
              <View style={styles.stack}>
                <View style={[styles.lockedBox, { backgroundColor: palette.accentSoft, borderColor: palette.border }]}>
                  <Ionicons name="shield-checkmark" size={16} color="#2563eb" />
                  <Text style={{ flex: 1, fontSize: 12, color: palette.text }}>
                    Branch ({activeDiscipline?.name || 'Engineering'}) &amp; Mode ({isWork ? 'Work Mode' : 'Learn Mode'}) are permanently locked.
                  </Text>
                </View>

                <View style={[styles.card, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}>
                  <Text style={[styles.label, { color: palette.textSecondary }]}>Display Name</Text>
                  <TextInput
                    style={[styles.input, { backgroundColor: palette.surface, color: palette.text, borderColor: palette.border }]}
                    value={nameInput}
                    onChangeText={setNameInput}
                    placeholder="Full Name"
                    placeholderTextColor={palette.textMuted}
                  />

                  <Text style={[styles.label, { color: palette.textSecondary }]}>University / Organization</Text>
                  <TextInput
                    style={[styles.input, { backgroundColor: palette.surface, color: palette.text, borderColor: palette.border }]}
                    value={universityInput}
                    onChangeText={setUniversityInput}
                    placeholder="University or Company"
                    placeholderTextColor={palette.textMuted}
                  />

                  <Text style={[styles.label, { color: palette.textSecondary }]}>
                    {isWork ? 'Experience (Years)' : 'Current Semester (1-12)'}
                  </Text>
                  <TextInput
                    style={[styles.input, { backgroundColor: palette.surface, color: palette.text, borderColor: palette.border }]}
                    value={isWork ? expInput : semesterInput}
                    onChangeText={isWork ? setExpInput : setSemesterInput}
                    keyboardType="numeric"
                  />

                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: palette.primary, marginTop: 4 }]}
                    onPress={() => handleSaveAccount()}
                    disabled={saving}
                  >
                    <Text style={[styles.primaryBtnText, { color: palette.primaryText }]}>
                      {saving ? 'Saving...' : 'Save Account Details'}
                    </Text>
                  </TouchableOpacity>
                </View>

                <View style={[styles.card, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}>
                  <Text style={[styles.cardTitle, { color: palette.text }]}>Change Password</Text>
                  <TextInput
                    style={[styles.input, { backgroundColor: palette.surface, color: palette.text, borderColor: palette.border }]}
                    value={currentPw}
                    onChangeText={setCurrentPw}
                    secureTextEntry
                    placeholder="Current password"
                    placeholderTextColor={palette.textMuted}
                  />
                  <TextInput
                    style={[styles.input, { backgroundColor: palette.surface, color: palette.text, borderColor: palette.border }]}
                    value={newPw}
                    onChangeText={setNewPw}
                    secureTextEntry
                    placeholder="New password (6+ chars)"
                    placeholderTextColor={palette.textMuted}
                  />
                  <TextInput
                    style={[styles.input, { backgroundColor: palette.surface, color: palette.text, borderColor: palette.border }]}
                    value={confirmPw}
                    onChangeText={setConfirmPw}
                    secureTextEntry
                    placeholder="Confirm new password"
                    placeholderTextColor={palette.textMuted}
                  />
                  <TouchableOpacity
                    style={[styles.secondaryBtn, { borderColor: palette.border }]}
                    onPress={handleChangePassword}
                    disabled={saving}
                  >
                    <Text style={{ color: palette.text, fontWeight: '600', fontSize: 13 }}>Update Password</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {activeTab === 'security' && (
              <View style={styles.stack}>
                <View style={[styles.card, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}>
                  <Text style={[styles.cardTitle, { color: palette.text }]}>Usage &amp; Session</Text>
                  <Text style={[styles.rowDesc, { color: palette.textSecondary, marginBottom: 10 }]}>
                    AI requests: {stats.ai_usage_count ?? 0} ({stats.total_tokens ?? 0} total tokens).
                  </Text>
                  <TouchableOpacity
                    style={[styles.secondaryBtn, { borderColor: palette.border }]}
                    onPress={() => {
                      onClose();
                      if (onLogout) onLogout();
                    }}
                  >
                    <Ionicons name="log-out-outline" size={16} color={palette.text} />
                    <Text style={{ color: palette.text, fontWeight: '600', fontSize: 13 }}>Sign Out This Device</Text>
                  </TouchableOpacity>
                </View>

                <View style={[styles.card, { backgroundColor: palette.dangerSoft, borderColor: palette.danger }]}>
                  <Text style={[styles.cardTitle, { color: palette.danger }]}>Delete Account Permanently</Text>
                  {isAdminUser ? (
                    <Text style={[styles.rowDesc, { color: palette.textSecondary }]}>
                      Primary administrator accounts cannot be self-deleted. Use Data Controls to clear chats or logs instead.
                    </Text>
                  ) : (
                    <>
                      <Text style={[styles.rowDesc, { color: palette.textSecondary, marginBottom: 10 }]}>
                        Permanently erases your account, chats, uploaded files, and calculation logs. This cannot be undone.
                      </Text>
                      <TextInput
                        style={[styles.input, { backgroundColor: palette.surface, color: palette.text, borderColor: palette.border }]}
                        value={deletePw}
                        onChangeText={setDeletePw}
                        secureTextEntry
                        placeholder="Account password"
                        placeholderTextColor={palette.textMuted}
                      />
                      <TextInput
                        style={[styles.input, { backgroundColor: palette.surface, color: palette.text, borderColor: palette.border }]}
                        value={deleteConfirm}
                        onChangeText={setDeleteConfirm}
                        autoCapitalize="characters"
                        placeholder="Type DELETE to confirm"
                        placeholderTextColor={palette.textMuted}
                      />
                      <TouchableOpacity
                        style={[styles.dangerBtn, { backgroundColor: palette.danger }]}
                        onPress={handleDeleteAccount}
                        disabled={saving}
                      >
                        <Text style={{ color: '#ffffff', fontWeight: '700', fontSize: 13.5 }}>
                          {saving ? 'Deleting...' : 'Permanently Delete Account'}
                        </Text>
                      </TouchableOpacity>
                    </>
                  )}
                </View>
              </View>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.56)', justifyContent: 'flex-end' },
  sheet: { flex: 0.86, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 18, paddingTop: 10 },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: '#94a3b8', alignSelf: 'center', marginBottom: 12 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  avatar: { width: 40, height: 40, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  avatarText: { color: '#ffffff', fontSize: 17, fontWeight: '700' },
  title: { fontSize: 17, fontWeight: '700' },
  subtitle: { fontSize: 12, marginTop: 1 },
  iconBtn: { padding: 6 },
  tabsRow: { flexDirection: 'row', padding: 4, borderRadius: 12, borderWidth: 1, gap: 4, marginBottom: 12 },
  tabPill: { flex: 1, paddingVertical: 8, borderRadius: 9, alignItems: 'center' },
  tabText: { fontSize: 12.5, fontWeight: '700' },
  noticeBox: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 10, borderWidth: 1, marginBottom: 10 },
  stack: { gap: 12 },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  statCard: { width: '48.5%', borderWidth: 1, borderRadius: 12, padding: 11 },
  statVal: { fontSize: 18, fontWeight: '800' },
  statLbl: { fontSize: 11.5, marginTop: 2 },
  card: { borderWidth: 1, borderRadius: 14, padding: 13 },
  cardTitle: { fontSize: 14, fontWeight: '700', marginBottom: 8 },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 },
  rowTitle: { fontSize: 13.5, fontWeight: '600' },
  rowDesc: { fontSize: 12, lineHeight: 17, marginTop: 2 },
  primaryBtn: { height: 44, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  primaryBtnText: { fontSize: 14, fontWeight: '700' },
  secondaryBtn: { height: 42, borderRadius: 11, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  clearBtnsStack: { gap: 8 },
  outlineDangerBtn: { height: 42, borderRadius: 11, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  dangerBtn: { height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  lockedBox: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 11, padding: 10 },
  label: { fontSize: 12, fontWeight: '600', marginBottom: 4, marginTop: 4 },
  input: { height: 42, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, fontSize: 13.5, marginBottom: 8 },
});
