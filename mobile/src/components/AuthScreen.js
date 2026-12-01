import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DISCIPLINES, getPalette } from '../constants/config';

export default function AuthScreen({
  isDark,
  topInset,
  authMode,
  setAuthMode,
  otpStep,
  setOtpStep,
  forgotStep,
  setForgotStep,
  emailInput,
  setEmailInput,
  otpInput,
  setOtpInput,
  usernameInput,
  setUsernameInput,
  passwordInput,
  setPasswordInput,
  newPasswordInput,
  setNewPasswordInput,
  fullNameInput,
  setFullNameInput,
  phoneInput,
  setPhoneInput,
  regDiscipline,
  setRegDiscipline,
  regMode,
  setRegMode,
  countdown,
  isAuthLoading,
  authAlert,
  setAuthAlert,
  onSendOtp,
  onVerifyOtp,
  onPasswordLogin,
  onRegister,
  onForgotSendOtp,
  onForgotReset,
  onOpenWebApp,
}) {
  const palette = getPalette(isDark);
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);

  const inputStyle = [
    styles.input,
    {
      backgroundColor: palette.surfaceAlt,
      color: palette.text,
      borderColor: palette.border,
    },
  ];

  return (
    <View style={[styles.container, { backgroundColor: palette.bg, paddingTop: topInset }]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <View style={[styles.authCard, { backgroundColor: palette.surface, borderColor: palette.border }]}>
          <View style={styles.brandBox}>
            <View style={[styles.brandLogoPill, { backgroundColor: '#fafafa', borderColor: palette.border }]}>
              <Image source={require('../../assets/auth-logo.png')} style={styles.brandBannerImg} resizeMode="contain" />
            </View>
            <Text style={[styles.brandSubtitle, { color: palette.textSecondary }]}>
              AI Engineering Assistant & Deterministic Calculation Suite
            </Text>
          </View>

          <View style={[styles.authTabPill, { backgroundColor: palette.surfaceAlt }]}>
            {[
              { id: 'otp', label: 'Email OTP' },
              { id: 'login', label: 'Password' },
              { id: 'register', label: 'Register' },
            ].map((tab) => {
              const active = authMode === tab.id;
              return (
                <TouchableOpacity
                  key={tab.id}
                  style={[styles.authTabOption, active && { backgroundColor: palette.surface }]}
                  onPress={() => {
                    setAuthMode(tab.id);
                    setAuthAlert(null);
                  }}
                >
                  <Text style={[styles.authTabText, { color: active ? palette.text : palette.textSecondary }]}>
                    {tab.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {authAlert && (
            <View
              style={[
                styles.alertBox,
                { backgroundColor: authAlert.type === 'error' ? palette.dangerSoft : palette.successSoft },
              ]}
            >
              <Ionicons
                name={authAlert.type === 'error' ? 'alert-circle' : 'checkmark-circle'}
                size={18}
                color={authAlert.type === 'error' ? palette.danger : palette.success}
              />
              <Text
                style={[
                  styles.alertText,
                  { color: authAlert.type === 'error' ? palette.danger : palette.success },
                ]}
              >
                {authAlert.text}
              </Text>
            </View>
          )}

          {authMode === 'otp' && (
            <View>
              {otpStep === 'enter-email' ? (
                <>
                  <TextInput
                    style={inputStyle}
                    placeholder="Student or Faculty Email"
                    placeholderTextColor={palette.textMuted}
                    value={emailInput}
                    onChangeText={setEmailInput}
                    keyboardType="email-address"
                    autoCapitalize="none"
                    returnKeyType="done"
                    onSubmitEditing={onSendOtp}
                  />
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: palette.primary }]}
                    onPress={onSendOtp}
                    disabled={isAuthLoading}
                  >
                    {isAuthLoading ? (
                      <ActivityIndicator color={palette.primaryText} />
                    ) : (
                      <Text style={[styles.primaryBtnText, { color: palette.primaryText }]}>Send OTP Code</Text>
                    )}
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  <Text style={[styles.helperHint, { color: palette.textSecondary }]}>
                    Code sent to {emailInput.trim().toLowerCase()}
                  </Text>
                  <TextInput
                    style={[inputStyle, styles.otpInput]}
                    placeholder="000000"
                    placeholderTextColor={palette.textMuted}
                    value={otpInput}
                    onChangeText={setOtpInput}
                    keyboardType="number-pad"
                    maxLength={6}
                  />
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: palette.primary }]}
                    onPress={onVerifyOtp}
                    disabled={isAuthLoading}
                  >
                    {isAuthLoading ? (
                      <ActivityIndicator color={palette.primaryText} />
                    ) : (
                      <Text style={[styles.primaryBtnText, { color: palette.primaryText }]}>Verify & Sign In</Text>
                    )}
                  </TouchableOpacity>
                  <View style={styles.otpActionRow}>
                    <TouchableOpacity onPress={() => setOtpStep('enter-email')}>
                      <Text style={[styles.linkText, { color: palette.textSecondary }]}>Change email</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={onSendOtp} disabled={countdown > 0 || isAuthLoading}>
                      <Text
                        style={[
                          styles.linkText,
                          { color: countdown > 0 ? palette.textMuted : palette.accent, fontWeight: '600' },
                        ]}
                      >
                        {countdown > 0 ? `Resend in ${countdown}s` : 'Resend Code'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
            </View>
          )}

          {authMode === 'login' && (
            <View>
              <TextInput
                style={inputStyle}
                placeholder="Username or Email"
                placeholderTextColor={palette.textMuted}
                value={usernameInput}
                onChangeText={setUsernameInput}
                autoCapitalize="none"
              />
              <View style={[styles.passwordWrap, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}>
                <TextInput
                  style={[styles.passwordInput, { color: palette.text }]}
                  placeholder="Password"
                  placeholderTextColor={palette.textMuted}
                  value={passwordInput}
                  onChangeText={setPasswordInput}
                  secureTextEntry={!showPassword}
                  returnKeyType="done"
                  onSubmitEditing={onPasswordLogin}
                />
                <TouchableOpacity onPress={() => setShowPassword((prev) => !prev)} style={styles.eyeBtn}>
                  <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={19} color={palette.textMuted} />
                </TouchableOpacity>
              </View>
              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: palette.primary }]}
                onPress={onPasswordLogin}
                disabled={isAuthLoading}
              >
                {isAuthLoading ? (
                  <ActivityIndicator color={palette.primaryText} />
                ) : (
                  <Text style={[styles.primaryBtnText, { color: palette.primaryText }]}>Sign In</Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => {
                  setAuthMode('forgot');
                  setForgotStep('request-otp');
                  setAuthAlert(null);
                }}
                style={styles.centerLink}
              >
                <Text style={[styles.linkText, { color: palette.textSecondary }]}>Forgot password?</Text>
              </TouchableOpacity>
            </View>
          )}

          {authMode === 'register' && (
            <View>
              <TextInput
                style={inputStyle}
                placeholder="Full Name *"
                placeholderTextColor={palette.textMuted}
                value={fullNameInput}
                onChangeText={setFullNameInput}
              />
              <TextInput
                style={inputStyle}
                placeholder="Email Address *"
                placeholderTextColor={palette.textMuted}
                value={emailInput}
                onChangeText={setEmailInput}
                keyboardType="email-address"
                autoCapitalize="none"
              />
              <TextInput
                style={inputStyle}
                placeholder="Phone Number (Optional)"
                placeholderTextColor={palette.textMuted}
                value={phoneInput}
                onChangeText={setPhoneInput}
                keyboardType="phone-pad"
              />
              <TextInput
                style={inputStyle}
                placeholder="Username *"
                placeholderTextColor={palette.textMuted}
                value={usernameInput}
                onChangeText={setUsernameInput}
                autoCapitalize="none"
              />
              <View style={[styles.passwordWrap, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}>
                <TextInput
                  style={[styles.passwordInput, { color: palette.text }]}
                  placeholder="Password (min 6 characters) *"
                  placeholderTextColor={palette.textMuted}
                  value={passwordInput}
                  onChangeText={setPasswordInput}
                  secureTextEntry={!showPassword}
                />
                <TouchableOpacity onPress={() => setShowPassword((prev) => !prev)} style={styles.eyeBtn}>
                  <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={19} color={palette.textMuted} />
                </TouchableOpacity>
              </View>

              <Text style={[styles.branchLabel, { color: palette.textSecondary }]}>
                Select Engineering Branch (Permanent):
              </Text>
              <View style={styles.branchChipRow}>
                {DISCIPLINES.map((d) => {
                  const selected = regDiscipline === d.id;
                  return (
                    <TouchableOpacity
                      key={d.id}
                      style={[
                        styles.chipBtn,
                        { backgroundColor: selected ? palette.primary : palette.surfaceAlt },
                      ]}
                      onPress={() => setRegDiscipline(d.id)}
                    >
                      <Text style={[styles.chipText, { color: selected ? palette.primaryText : palette.textSecondary }]}>
                        {d.short}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={[styles.branchLabel, { color: palette.textSecondary }]}>
                Select Operating Mode (Permanent):
              </Text>
              <View style={styles.modeGrid}>
                {[
                  {
                    id: 'learn',
                    title: 'Learn Mode (Student)',
                    icon: 'school-outline',
                    desc: 'Step-by-step guidance, formulas & exam prep',
                  },
                  {
                    id: 'work',
                    title: 'Work Mode (Field)',
                    icon: 'briefcase-outline',
                    desc: 'Concise solutions, standards & field codes',
                  },
                ].map((opt) => {
                  const selected = regMode === opt.id;
                  return (
                    <TouchableOpacity
                      key={opt.id}
                      style={[
                        styles.modeCard,
                        {
                          backgroundColor: selected ? palette.accentSoft : palette.surfaceAlt,
                          borderColor: selected ? palette.accent : palette.border,
                        },
                      ]}
                      onPress={() => setRegMode && setRegMode(opt.id)}
                    >
                      <View style={styles.modeCardHeader}>
                        <Ionicons
                          name={opt.icon}
                          size={15}
                          color={selected ? palette.accent : palette.textSecondary}
                        />
                        <Text
                          style={[
                            styles.modeCardTitle,
                            { color: selected ? palette.text : palette.textSecondary },
                          ]}
                        >
                          {opt.title}
                        </Text>
                      </View>
                      <Text style={[styles.modeCardDesc, { color: palette.textMuted }]}>
                        {opt.desc}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <View
                style={[
                  styles.permanentNoticeBox,
                  { backgroundColor: palette.accentSoft, borderColor: palette.border },
                ]}
              >
                <Ionicons name="shield-checkmark-outline" size={16} color={palette.accent} />
                <Text style={[styles.permanentNoticeText, { color: palette.textSecondary }]}>
                  Permanent Choice: Engineering Branch and Operating Mode are selected once at account creation and cannot be changed later.
                </Text>
              </View>

              <TouchableOpacity
                style={[styles.primaryBtn, { backgroundColor: palette.primary }]}
                onPress={onRegister}
                disabled={isAuthLoading}
              >
                {isAuthLoading ? (
                  <ActivityIndicator color={palette.primaryText} />
                ) : (
                  <Text style={[styles.primaryBtnText, { color: palette.primaryText }]}>Complete Registration</Text>
                )}
              </TouchableOpacity>
            </View>
          )}

          {authMode === 'forgot' && (
            <View>
              {forgotStep === 'request-otp' ? (
                <>
                  <TextInput
                    style={inputStyle}
                    placeholder="Registered Email"
                    placeholderTextColor={palette.textMuted}
                    value={emailInput}
                    onChangeText={setEmailInput}
                    keyboardType="email-address"
                    autoCapitalize="none"
                  />
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: palette.primary }]}
                    onPress={onForgotSendOtp}
                    disabled={isAuthLoading}
                  >
                    {isAuthLoading ? (
                      <ActivityIndicator color={palette.primaryText} />
                    ) : (
                      <Text style={[styles.primaryBtnText, { color: palette.primaryText }]}>Send Reset Code</Text>
                    )}
                  </TouchableOpacity>
                </>
              ) : (
                <>
                  <TextInput
                    style={[inputStyle, styles.otpInput]}
                    placeholder="6-digit reset code"
                    placeholderTextColor={palette.textMuted}
                    value={otpInput}
                    onChangeText={setOtpInput}
                    keyboardType="number-pad"
                    maxLength={6}
                  />
                  <View style={[styles.passwordWrap, { backgroundColor: palette.surfaceAlt, borderColor: palette.border }]}>
                    <TextInput
                      style={[styles.passwordInput, { color: palette.text }]}
                      placeholder="Enter new password"
                      placeholderTextColor={palette.textMuted}
                      value={newPasswordInput}
                      onChangeText={setNewPasswordInput}
                      secureTextEntry={!showNewPassword}
                    />
                    <TouchableOpacity onPress={() => setShowNewPassword((prev) => !prev)} style={styles.eyeBtn}>
                      <Ionicons name={showNewPassword ? 'eye-off-outline' : 'eye-outline'} size={19} color={palette.textMuted} />
                    </TouchableOpacity>
                  </View>
                  <TouchableOpacity
                    style={[styles.primaryBtn, { backgroundColor: palette.primary }]}
                    onPress={onForgotReset}
                    disabled={isAuthLoading}
                  >
                    {isAuthLoading ? (
                      <ActivityIndicator color={palette.primaryText} />
                    ) : (
                      <Text style={[styles.primaryBtnText, { color: palette.primaryText }]}>Set New Password</Text>
                    )}
                  </TouchableOpacity>
                  <View style={styles.otpActionRow}>
                    <TouchableOpacity onPress={() => setForgotStep('request-otp')}>
                      <Text style={[styles.linkText, { color: palette.textSecondary }]}>Change email</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={onForgotSendOtp} disabled={countdown > 0 || isAuthLoading}>
                      <Text
                        style={[
                          styles.linkText,
                          { color: countdown > 0 ? palette.textMuted : palette.accent, fontWeight: '600' },
                        ]}
                      >
                        {countdown > 0 ? `Resend in ${countdown}s` : 'Resend Code'}
                      </Text>
                    </TouchableOpacity>
                  </View>
                </>
              )}
              <TouchableOpacity
                onPress={() => {
                  setAuthMode('login');
                  setAuthAlert(null);
                }}
                style={styles.centerLink}
              >
                <Text style={[styles.linkText, { color: palette.textSecondary }]}>Back to sign in</Text>
              </TouchableOpacity>
            </View>
          )}

          {onOpenWebApp && (
            <TouchableOpacity onPress={onOpenWebApp} style={styles.webBridgeBtn}>
              <Ionicons name="globe-outline" size={15} color={palette.accent} />
              <Text style={[styles.webBridgeText, { color: palette.accent }]}>
                Prefer Desktop? Open EngiBot Web Version
              </Text>
              <Ionicons name="open-outline" size={13} color={palette.accent} />
            </TouchableOpacity>
          )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { padding: 18, justifyContent: 'center', minHeight: '100%' },
  authCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 20,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 3,
  },
  brandBox: { alignItems: 'center', marginBottom: 22 },
  brandLogoPill: {
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 20,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
  },
  brandBannerImg: {
    width: 224,
    height: 86,
  },
  brandSubtitle: { fontSize: 13, marginTop: 4, textAlign: 'center', lineHeight: 18 },
  authTabPill: { flexDirection: 'row', borderRadius: 12, padding: 4, marginBottom: 16 },
  authTabOption: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  authTabText: { fontSize: 13, fontWeight: '600' },
  alertBox: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 10, marginBottom: 14 },
  alertText: { fontSize: 13, flex: 1 },
  input: {
    height: 48,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 16,
    fontSize: 14,
    marginBottom: 12,
  },
  otpInput: {
    letterSpacing: 6,
    textAlign: 'center',
    fontSize: 20,
    fontWeight: '700',
  },
  helperHint: {
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 10,
  },
  passwordWrap: {
    height: 48,
    borderWidth: 1,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    paddingLeft: 16,
    paddingRight: 8,
  },
  passwordInput: { flex: 1, fontSize: 14, height: '100%' },
  eyeBtn: { padding: 8 },
  primaryBtn: { height: 48, borderRadius: 24, justifyContent: 'center', alignItems: 'center', marginTop: 4 },
  primaryBtnText: { fontSize: 15, fontWeight: '700' },
  otpActionRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 14, paddingHorizontal: 4 },
  centerLink: { alignSelf: 'center', marginTop: 14 },
  linkText: { fontSize: 13 },
  branchLabel: { fontSize: 12, marginBottom: 8, marginTop: 2 },
  branchChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 14 },
  chipBtn: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 16 },
  chipText: { fontSize: 12, fontWeight: '600' },
  modeGrid: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  modeCard: {
    flex: 1,
    borderWidth: 1.2,
    borderRadius: 12,
    padding: 10,
  },
  modeCardHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  modeCardTitle: { fontSize: 12, fontWeight: '700', flexShrink: 1 },
  modeCardDesc: { fontSize: 11, lineHeight: 15 },
  permanentNoticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 14,
  },
  permanentNoticeText: { fontSize: 11.5, lineHeight: 16, flex: 1 },
  webBridgeBtn: {
    marginTop: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
  },
  webBridgeText: { fontSize: 13, fontWeight: '600' },
});
