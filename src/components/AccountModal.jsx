import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  HardDrive,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { computeLevelState } from '../data/ProgressionSystem.js';
import {
  isGoogleSignInSupportedEnvironment,
  loginPlayerWithEmail,
  registerPlayerWithEmail,
  signInPlayerWithGoogle,
  signOutPlayerAccount,
} from '../firebase/playerSync.js';
import { copyTextToClipboard } from '../multiplayer/shareLinks.js';
import { getCharacterFacePreviewUrl } from '../systems/CartoonArt.js';
import { CoinTreasuryBadge } from './CoinUI.jsx';

export default function AccountModal({
  profile,
  authUser,
  cloudStatus = 'synced',
  customFacePreview = '',
  onAuthSynced,
  onClose,
}) {
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [copiedUid, setCopiedUid] = useState(false);

  const [authTab, setAuthTab] = useState('google'); // 'google' | 'signin' | 'signup'
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [usernameInput, setUsernameInput] = useState(profile?.username || '');

  const levelState = useMemo(() => computeLevelState(profile?.xp || 0), [profile?.xp]);
  const displayLevel = Math.max(1, Number(profile?.accountLevel) || 1, levelState.level);
  const isGuest = !authUser || Boolean(authUser.isAnonymous);
  const uid = authUser?.uid || profile?.uid || 'local-player';
  const googleSupported = useMemo(() => isGoogleSignInSupportedEnvironment(), []);

  const avatarUrl = useMemo(
    () =>
      getCharacterFacePreviewUrl(
        profile?.selectedCharacter || 'crimson_knight',
        customFacePreview,
        Boolean(profile?.customFace?.enabled && customFacePreview)
      ),
    [profile?.selectedCharacter, profile?.customFace?.enabled, customFacePreview]
  );

  const handleCopyUid = async () => {
    const ok = await copyTextToClipboard(uid);
    if (ok) {
      setCopiedUid(true);
      setTimeout(() => setCopiedUid(false), 1800);
    }
  };

  const handleGoogleSignIn = async () => {
    if (busy) return;
    setBusy(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await signInPlayerWithGoogle();
      if (res?.redirected) {
        setSuccessMsg('Redirecting to Google Sign-In...');
        return;
      }
      await onAuthSynced?.(res.user);
      setSuccessMsg(
        res.linked ? 'Progress linked to your Google account!' : 'Signed in with Google! Cloud sync active.'
      );
    } catch (err) {
      setErrorMsg(err?.message || 'Could not sign in with Google right now.');
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSignIn = async (e) => {
    e.preventDefault();
    if (busy || !emailInput || !passwordInput) return;
    setBusy(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await loginPlayerWithEmail(emailInput, passwordInput);
      await onAuthSynced?.(res.user);
      setSuccessMsg('Signed in successfully! Cloud sync active.');
    } catch (err) {
      setErrorMsg(err?.message || 'Could not sign in with email and password.');
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSignUp = async (e) => {
    e.preventDefault();
    if (busy || !emailInput || !passwordInput) return;
    setBusy(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const res = await registerPlayerWithEmail(emailInput, passwordInput, usernameInput || profile?.username);
      await onAuthSynced?.(res.user);
      setSuccessMsg('Account created successfully! Cloud sync active.');
    } catch (err) {
      setErrorMsg(err?.message || 'Could not create account with email and password.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (busy) return;
    setBusy(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      await signOutPlayerAccount();
      setSuccessMsg('Signed out cleanly.');
    } catch (err) {
      setErrorMsg(err?.message || 'Could not sign out.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[55] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4 md:p-5 [@media(max-height:520px)]:p-2">
      <div className="cartoon-panel animate-cartoon-pop w-full max-w-xl max-h-[92dvh] rounded-3xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3 border-b-[3px] border-[#101521] bg-[#243354] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="cartoon-btn-sm w-10 h-10 rounded-2xl bg-gradient-to-b from-[#38BDF8] to-[#0284C7] flex items-center justify-center text-[#FFFDF7] shrink-0">
              <User className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-lg sm:text-2xl font-bold text-[#FFFDF7] leading-tight truncate comic-stroke-sm">
                Your Profile
              </h2>
              <p className="text-xs text-slate-300 font-bold truncate">
                Character, Level &amp; Progress
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <CoinTreasuryBadge coins={profile?.coins || 0} size="sm" />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="cartoon-btn-sm w-10 h-10 rounded-2xl bg-[#34466E] hover:bg-[#415787] text-[#FFFDF7] flex items-center justify-center cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto custom-scroll flex-1 space-y-4">
          {/* Character Profile + Level Hero Card */}
          <div className="cartoon-card !bg-gradient-to-br !from-[#2B3E68] !to-[#1A2642] rounded-3xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3.5 min-w-0">
                {/* Player Consistent Circular Character Face */}
                <div className="relative shrink-0">
                  <div className="w-16 h-16 sm:w-[70px] sm:h-[70px] rounded-full bg-[#141C2E] border-[3px] border-[#101521] shadow-[inset_0_2px_0_rgba(255,255,255,0.22),0_4px_0_#0A0E17] overflow-hidden flex items-center justify-center p-0.5">
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt={profile?.username || 'Player'}
                        className="w-full h-full object-contain rounded-full"
                      />
                    ) : (
                      <User className="w-8 h-8 text-[#FFD426]" />
                    )}
                  </div>
                  <span className="absolute -bottom-1 -right-1 px-2 py-0.5 rounded-full bg-gradient-to-b from-[#FFD426] to-[#F59E0B] border-2 border-[#101521] font-mono-num text-[11px] font-black text-[#2E1900] shadow-[0_2px_0_#0A0E17]">
                    Lv.{displayLevel}
                  </span>
                </div>

                <div className="min-w-0 space-y-1">
                  <div className="font-display text-xl sm:text-2xl font-bold text-[#FFFDF7] truncate comic-stroke-sm leading-tight">
                    {profile?.username || 'Player'}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#143025] border border-[#34D399]/40 text-[#34D399]">
                      {!isGuest && cloudStatus === 'synced' ? (
                        <Cloud className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <HardDrive className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>
                        {!isGuest && cloudStatus === 'synced'
                          ? 'Cloud Sync Active'
                          : 'Auto-Save Active'}
                      </span>
                    </span>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={handleCopyUid}
                title="Copy Player ID"
                className="cartoon-well px-3 py-1.5 rounded-xl text-[11px] font-mono-num font-bold text-slate-200 hover:border-[#FFD426] flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <span>ID: {String(uid).slice(0, 8)}</span>
                {copiedUid ? <Check className="w-3.5 h-3.5 text-[#34D399]" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>

            {/* XP Progress Bar */}
            <div className="cartoon-well rounded-2xl p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-extrabold">
                <span className="text-[#FFD426]">
                  Level {displayLevel} Progress
                </span>
                <span className="font-mono-num text-slate-100">
                  {levelState.xpIntoLevel.toLocaleString()} / {levelState.xpNeededForNext.toLocaleString()} XP
                </span>
              </div>
              <div className="w-full h-3.5 rounded-full bg-[#0C111C] border border-[#101521] p-0.5 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#34D399] via-[#FFD426] to-[#FF8A1E] transition-all duration-300"
                  style={{ width: `${Math.max(4, levelState.progressPct)}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-300">
                <span>Total XP: {levelState.totalXp.toLocaleString()}</span>
                <span className="text-[#38BDF8]">{levelState.xpRemaining.toLocaleString()} XP to Lv. {displayLevel + 1}</span>
              </div>
            </div>
          </div>

          {/* Player Profile Stats */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
            <div className="cartoon-card rounded-2xl p-3.5 text-center flex flex-col items-center justify-center">
              <div className="font-mono-num text-xl sm:text-2xl font-black text-[#FFD426]">
                {displayLevel}
              </div>
              <div className="text-[11px] font-bold text-slate-300 mt-0.5">Level</div>
            </div>
            <div className="cartoon-card rounded-2xl p-3.5 text-center flex flex-col items-center justify-center">
              <div className="font-mono-num text-xl sm:text-2xl font-black text-[#FFFDF7]">
                {Number(profile?.totalKills || 0).toLocaleString()}
              </div>
              <div className="text-[11px] font-bold text-slate-300 mt-0.5">Total Kills</div>
            </div>
            <div className="cartoon-card rounded-2xl p-3.5 text-center flex flex-col items-center justify-center">
              <div className="font-mono-num text-xl sm:text-2xl font-black text-[#FF8A1E]">
                {Number(profile?.bestScore || 0).toLocaleString()}
              </div>
              <div className="text-[11px] font-bold text-slate-300 mt-0.5">Best Score</div>
            </div>
          </div>

          {/* Account Sync / Save Card */}
          <div className="cartoon-card rounded-3xl p-4 sm:p-5 space-y-4">
            {!isGuest && authUser ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-[#143025] border-2 border-[#34D399] flex items-center justify-center text-[#34D399] shrink-0">
                    <ShieldCheck className="w-6 h-6" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-[#FFFDF7] truncate">
                      {authUser.email || authUser.displayName || 'Connected Player'}
                    </div>
                    <div className="text-xs font-bold text-[#34D399]">
                      Cloud Backup Enabled Across Devices
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={busy}
                  className="cartoon-btn-sm px-4 py-2 rounded-xl bg-[#4A1C28] hover:bg-[#612434] text-rose-200 text-xs font-display font-bold flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Auth Method Tabs */}
                <div className="grid grid-cols-3 gap-1.5 cartoon-well p-1 rounded-2xl">
                  <button
                    type="button"
                    onClick={() => setAuthTab('google')}
                    className={`py-1.5 rounded-xl text-xs font-display font-bold transition-all cursor-pointer ${
                      authTab === 'google' ? 'bg-[#38BDF8] text-[#082032] shadow' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Google
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthTab('signin')}
                    className={`py-1.5 rounded-xl text-xs font-display font-bold transition-all cursor-pointer ${
                      authTab === 'signin' ? 'bg-[#34D399] text-[#072617] shadow' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuthTab('signup')}
                    className={`py-1.5 rounded-xl text-xs font-display font-bold transition-all cursor-pointer ${
                      authTab === 'signup' ? 'bg-[#FFD426] text-[#2E1900] shadow' : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    Sign Up
                  </button>
                </div>

                {authTab === 'google' && (
                  googleSupported ? (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                      <div>
                        <h3 className="font-display text-base font-bold text-[#FFFDF7] comic-stroke-sm">
                          Google Cloud Sync
                        </h3>
                        <p className="text-xs text-slate-300 font-bold mt-0.5">
                          Sign in with Google to sync your coins, face, skins, and level across devices.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleGoogleSignIn}
                        disabled={busy}
                        className="cartoon-btn-sm px-5 py-2.5 rounded-2xl bg-[#FFFDF7] hover:bg-slate-100 text-[#101521] text-xs font-display font-bold flex items-center justify-center gap-2 cursor-pointer shrink-0 disabled:opacity-50"
                      >
                        <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                          <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                          <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                          <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                          <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                        </svg>
                        <span>{busy ? 'Connecting...' : 'Sign in with Google'}</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5 pt-1">
                      <p className="text-xs text-slate-300 font-bold">
                        Google Sign-In popups are blocked inside embedded game frames. Use Email Sign-In or open the standalone web version to sign in with Google:
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <a
                          href="https://playbladefight.web.app/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="cartoon-btn-sm px-4 py-2 rounded-xl bg-[#FFFDF7] text-[#101521] text-xs font-display font-bold inline-flex items-center gap-1.5"
                        >
                          <span>Open playbladefight.web.app</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => setAuthTab('signin')}
                          className="cartoon-btn-sm px-4 py-2 rounded-xl bg-[#34D399] text-[#072617] text-xs font-display font-bold cursor-pointer"
                        >
                          Use Email Sign-In
                        </button>
                      </div>
                    </div>
                  )
                )}

                {authTab === 'signin' && (
                  <form onSubmit={handleEmailSignIn} className="space-y-3 pt-1">
                    <div>
                      <label className="block text-[11px] font-extrabold text-slate-300 uppercase tracking-wider mb-1">
                        Email Address
                      </label>
                      <div className="relative flex items-center">
                        <Mail className="absolute left-3 w-4 h-4 text-slate-400" />
                        <input
                          type="email"
                          required
                          value={emailInput}
                          onChange={(e) => setEmailInput(e.target.value)}
                          placeholder="warrior@example.com"
                          className="w-full cartoon-well rounded-xl pl-9 pr-3 py-2 text-xs font-bold text-[#FFFDF7] placeholder:text-slate-500 focus:outline-none focus:border-[#34D399]"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-extrabold text-slate-300 uppercase tracking-wider mb-1">
                        Password
                      </label>
                      <div className="relative flex items-center">
                        <KeyRound className="absolute left-3 w-4 h-4 text-slate-400" />
                        <input
                          type="password"
                          required
                          value={passwordInput}
                          onChange={(e) => setPasswordInput(e.target.value)}
                          placeholder="••••••••"
                          className="w-full cartoon-well rounded-xl pl-9 pr-3 py-2 text-xs font-bold text-[#FFFDF7] placeholder:text-slate-500 focus:outline-none focus:border-[#34D399]"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="cartoon-btn-sm w-full py-2.5 rounded-2xl bg-[#34D399] hover:bg-[#2fe6a4] text-[#072617] text-xs font-display font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <LogIn className="w-4 h-4" />
                      <span>{busy ? 'Signing In...' : 'Sign In with Email'}</span>
                    </button>
                  </form>
                )}

                {authTab === 'signup' && (
                  <form onSubmit={handleEmailSignUp} className="space-y-3 pt-1">
                    <div>
                      <label className="block text-[11px] font-extrabold text-slate-300 uppercase tracking-wider mb-1">
                        Player Name
                      </label>
                      <div className="relative flex items-center">
                        <User className="absolute left-3 w-4 h-4 text-slate-400" />
                        <input
                          type="text"
                          required
                          value={usernameInput}
                          onChange={(e) => setUsernameInput(e.target.value)}
                          placeholder="BladeMaster"
                          className="w-full cartoon-well rounded-xl pl-9 pr-3 py-2 text-xs font-bold text-[#FFFDF7] placeholder:text-slate-500 focus:outline-none focus:border-[#FFD426]"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-extrabold text-slate-300 uppercase tracking-wider mb-1">
                        Email Address
                      </label>
                      <div className="relative flex items-center">
                        <Mail className="absolute left-3 w-4 h-4 text-slate-400" />
                        <input
                          type="email"
                          required
                          value={emailInput}
                          onChange={(e) => setEmailInput(e.target.value)}
                          placeholder="warrior@example.com"
                          className="w-full cartoon-well rounded-xl pl-9 pr-3 py-2 text-xs font-bold text-[#FFFDF7] placeholder:text-slate-500 focus:outline-none focus:border-[#FFD426]"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-extrabold text-slate-300 uppercase tracking-wider mb-1">
                        Password (6+ chars)
                      </label>
                      <div className="relative flex items-center">
                        <KeyRound className="absolute left-3 w-4 h-4 text-slate-400" />
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={passwordInput}
                          onChange={(e) => setPasswordInput(e.target.value)}
                          placeholder="••••••••"
                          className="w-full cartoon-well rounded-xl pl-9 pr-3 py-2 text-xs font-bold text-[#FFFDF7] placeholder:text-slate-500 focus:outline-none focus:border-[#FFD426]"
                        />
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="cartoon-btn-sm w-full py-2.5 rounded-2xl bg-[#FFD426] hover:bg-[#f6cb12] text-[#2E1900] text-xs font-display font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <LogIn className="w-4 h-4" />
                      <span>{busy ? 'Creating Account...' : 'Create Account & Sign Up'}</span>
                    </button>
                  </form>
                )}
              </div>
            )}

            {errorMsg && (
              <div className="cartoon-well !border-amber-500/50 !bg-[#3B2610] px-3 py-2 rounded-xl text-xs font-bold text-amber-200">
                {errorMsg}
              </div>
            )}
            {successMsg && (
              <div className="cartoon-well !border-emerald-500/60 !bg-[#143025] px-3 py-2 rounded-xl text-xs font-bold text-[#34D399] flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{successMsg}</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
