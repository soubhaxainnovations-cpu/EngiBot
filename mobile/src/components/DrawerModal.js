import React, { useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getPalette } from '../constants/config';

export default function DrawerModal({
  visible,
  onClose,
  isDark,
  topInset,
  user,
  activeDiscipline,
  mode,
  conversations,
  currentConversationId,
  refreshing,
  onRefresh,
  onNewChat,
  onSelectConversation,
  onRenameConversation,
  onDeleteConversation,
  syncStatus = 'synced',
  onToggleTheme,
  onLogout,
  onOpenWebApp,
}) {
  const { width: screenWidth } = useWindowDimensions();
  const palette = getPalette(isDark);
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editingTitle, setEditingTitle] = useState('');

  const filteredConversations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return conversations || [];
    return (conversations || []).filter(
      (c) =>
        (c.title || '').toLowerCase().includes(q) ||
        (c.discipline || '').toLowerCase().includes(q) ||
        (c.last_message || '').toLowerCase().includes(q),
    );
  }, [conversations, searchQuery]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <TouchableOpacity style={styles.outsideTouch} activeOpacity={1} onPress={onClose} />
        <View
          style={[
            styles.panel,
            {
              width: Math.min(screenWidth * 0.82, 330),
              backgroundColor: palette.surface,
              borderRightWidth: 1,
              borderRightColor: palette.border,
              paddingTop: Platform.OS === 'ios' ? Math.max(topInset, 44) : topInset + 8,
            },
          ]}
        >
          <View style={styles.topRow}>
            <TouchableOpacity
              style={[styles.newChatBtn, { backgroundColor: palette.primary }]}
              onPress={onNewChat}
            >
              <Ionicons name="add-circle-outline" size={20} color={palette.primaryText} />
              <Text style={[styles.newChatText, { color: palette.primaryText }]}>New chat</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={onClose} style={styles.iconBtn} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Ionicons name="close" size={24} color={palette.textSecondary} />
            </TouchableOpacity>
          </View>

          <View style={{ paddingHorizontal: 14, marginBottom: 10 }}>
            <View
              style={[
                styles.quickBtn,
                {
                  backgroundColor: palette.surfaceAlt,
                  borderWidth: 1,
                  borderColor: palette.border,
                },
              ]}
            >
              <Ionicons name="school-outline" size={18} color={activeDiscipline.color || palette.accent} />
              <View style={{ flex: 1 }}>
                <Text style={[styles.quickText, { color: palette.text, flex: 0 }]} numberOfLines={1}>
                  {activeDiscipline.name}
                </Text>
                <Text style={{ fontSize: 10.5, color: palette.textMuted }}>
                  Permanent Branch • {mode === 'work' ? 'Work Mode' : 'Learn Mode'}
                </Text>
              </View>
              <Ionicons name="shield-checkmark" size={14} color="#2563eb" />
            </View>
          </View>

          {onOpenWebApp && (
            <View style={{ paddingHorizontal: 14, marginBottom: 10 }}>
              <TouchableOpacity
                style={[styles.quickBtn, { backgroundColor: palette.accentSoft }]}
                onPress={() => {
                  onClose();
                  onOpenWebApp();
                }}
              >
                <Ionicons name="globe-outline" size={18} color={palette.accent} />
                <Text style={[styles.quickText, { color: palette.accent }]} numberOfLines={1}>
                  Continue on Web Version
                </Text>
                <Ionicons name="open-outline" size={14} color={palette.accent} />
              </TouchableOpacity>
            </View>
          )}

          <View style={{ paddingHorizontal: 14, marginBottom: 8 }}>
            <View style={[styles.searchBox, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}>
              <Ionicons name="search-outline" size={15} color={palette.textMuted} />
              <TextInput
                style={[styles.searchInput, { color: palette.text }]}
                placeholder="Search sessions..."
                placeholderTextColor={palette.textMuted}
                value={searchQuery}
                onChangeText={setSearchQuery}
              />
              {searchQuery ? (
                <TouchableOpacity onPress={() => setSearchQuery('')}>
                  <Ionicons name="close-circle" size={16} color={palette.textMuted} />
                </TouchableOpacity>
              ) : null}
            </View>
          </View>

          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionLabel, { color: palette.textMuted }]}>
              RECENT SESSIONS ({filteredConversations.length})
            </Text>
            <View style={[styles.syncBadge, { backgroundColor: palette.successSoft }]}>
              <View style={[styles.syncDot, { backgroundColor: palette.success }]} />
              <Text style={[styles.syncBadgeText, { color: palette.success }]}>
                {syncStatus === 'syncing' ? 'Syncing' : 'Web Synced'}
              </Text>
            </View>
          </View>

          <ScrollView
            style={{ flex: 1 }}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={palette.accent} />}
          >
            {filteredConversations.length > 0 ? (
              filteredConversations.map((c) => {
                const isActive = currentConversationId === c.id;
                const isEditing = editingId === c.id;
                return (
                  <View
                    key={c.id}
                    style={[
                      styles.chatItemRow,
                      { backgroundColor: isActive ? palette.accentSoft : 'transparent' },
                    ]}
                  >
                    {isEditing ? (
                      <View style={styles.editRow}>
                        <TextInput
                          style={[styles.editInput, { color: palette.text, borderColor: palette.accent, backgroundColor: palette.surfaceAlt }]}
                          value={editingTitle}
                          onChangeText={setEditingTitle}
                          autoFocus
                          onSubmitEditing={async () => {
                            const nextVal = editingTitle.trim();
                            setEditingId(null);
                            if (nextVal && onRenameConversation) {
                              await onRenameConversation(c.id, nextVal);
                            }
                          }}
                        />
                        <TouchableOpacity
                          style={styles.deleteBtn}
                          onPress={async () => {
                            const nextVal = editingTitle.trim();
                            setEditingId(null);
                            if (nextVal && onRenameConversation) {
                              await onRenameConversation(c.id, nextVal);
                            }
                          }}
                        >
                          <Ionicons name="checkmark" size={16} color={palette.success} />
                        </TouchableOpacity>
                        <TouchableOpacity style={styles.deleteBtn} onPress={() => setEditingId(null)}>
                          <Ionicons name="close" size={16} color={palette.danger} />
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <>
                        <TouchableOpacity
                          style={styles.chatItemMain}
                          onPress={() => onSelectConversation(c)}
                        >
                          <Ionicons
                            name="chatbubble-ellipses-outline"
                            size={15}
                            color={isActive ? palette.accent : palette.textSecondary}
                          />
                          <View style={{ flex: 1 }}>
                            <Text
                              style={[
                                styles.chatTitle,
                                { color: isActive ? palette.text : palette.textSecondary, fontWeight: isActive ? '700' : '500' },
                              ]}
                              numberOfLines={1}
                            >
                              {c.title || 'Engineering Session'}
                            </Text>
                            <Text style={[styles.chatMeta, { color: palette.textMuted }]} numberOfLines={1}>
                              {(c.discipline || 'general').toUpperCase()}
                              {c.last_message ? ` • ${c.last_message}` : ''}
                            </Text>
                          </View>
                        </TouchableOpacity>
                        {onRenameConversation && (
                          <TouchableOpacity
                            style={styles.deleteBtn}
                            onPress={() => {
                              setEditingId(c.id);
                              setEditingTitle(c.title || '');
                            }}
                            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                          >
                            <Ionicons name="pencil-outline" size={14} color={palette.textMuted} />
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          style={styles.deleteBtn}
                          onPress={() => onDeleteConversation(c)}
                          hitSlop={{ top: 8, bottom: 8, left: 6, right: 8 }}
                        >
                          <Ionicons name="trash-outline" size={15} color={palette.textMuted} />
                        </TouchableOpacity>
                      </>
                    )}
                  </View>
                );
              })
            ) : (
              <View style={styles.emptySessions}>
                <Text style={{ color: palette.textMuted, fontSize: 13 }}>
                  {searchQuery ? 'No matching sessions found.' : 'No saved sessions yet.'}
                </Text>
              </View>
            )}
          </ScrollView>

          <View style={[styles.bottomSection, { borderTopColor: palette.border }]}>
            <View style={styles.userRow}>
              <View style={[styles.avatar, { backgroundColor: palette.surfaceAlt }]}>
                <Text style={{ color: palette.text, fontWeight: '700' }}>
                  {(user?.name || user?.username || 'U')[0].toUpperCase()}
                </Text>
              </View>
              <View style={{ flex: 1, marginLeft: 10 }}>
                <Text style={[styles.userName, { color: palette.text }]} numberOfLines={1}>
                  {user?.name || user?.username}
                </Text>
                <Text style={{ color: palette.textSecondary, fontSize: 11 }}>
                  {(user?.discipline || activeDiscipline.id).toUpperCase()} • {mode.toUpperCase()}
                </Text>
              </View>
              <TouchableOpacity onPress={onToggleTheme} style={styles.iconBtn}>
                <Ionicons name={isDark ? 'sunny-outline' : 'moon-outline'} size={20} color={palette.text} />
              </TouchableOpacity>
              <TouchableOpacity onPress={onLogout} style={styles.iconBtn}>
                <Ionicons name="log-out-outline" size={20} color={palette.danger} />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.58)', flexDirection: 'row' },
  outsideTouch: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
  panel: { height: '100%' },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, paddingBottom: 12 },
  newChatBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10, paddingHorizontal: 14, borderRadius: 20, marginRight: 8 },
  newChatText: { fontSize: 14, fontWeight: '700' },
  iconBtn: { padding: 6 },
  quickBtn: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, gap: 8 },
  quickText: { flex: 1, fontSize: 13, fontWeight: '600' },
  searchBox: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 38, borderRadius: 10, borderWidth: 1, paddingHorizontal: 10 },
  searchInput: { flex: 1, fontSize: 13, height: '100%' },
  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, marginVertical: 6 },
  sectionLabel: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  syncBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 10 },
  syncDot: { width: 6, height: 6, borderRadius: 3 },
  syncBadgeText: { fontSize: 10.5, fontWeight: '700' },
  chatItemRow: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 10, marginVertical: 2, borderRadius: 10, paddingRight: 8 },
  chatItemMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, paddingHorizontal: 10 },
  editRow: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingHorizontal: 8, gap: 4 },
  editInput: { flex: 1, fontSize: 13, borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 5 },
  chatTitle: { fontSize: 13 },
  chatMeta: { fontSize: 11, marginTop: 1 },
  deleteBtn: { padding: 6 },
  emptySessions: { paddingVertical: 20, paddingHorizontal: 16 },
  bottomSection: { borderTopWidth: 1, paddingHorizontal: 14, paddingVertical: 12 },
  userRow: { flexDirection: 'row', alignItems: 'center' },
  avatar: { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center' },
  userName: { fontSize: 14, fontWeight: '700' },
});
