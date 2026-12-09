import { supabase } from '../lib/supabase.js'
import { LOGO_SVG } from '../lib/logo.js'

const STRENGTH_WIDTH = ['0%', '20%', '40%', '60%', '80%', '100%']
const STRENGTH_COLOR = ['#ccc', '#E24B4A', '#E8A838', '#BA7517', '#3B6D11', '#3B6D11']
const STRENGTH_LABEL = ['', 'Weak', 'Fair', 'Good', 'Strong', 'Very strong']

// Sign-in / sign-up / reset-password screen. A successful sign-in is picked up
// by the onAuthStateChange listener in main.js, which then opens the app.
export function renderAuth() {
  const app = document.getElementById('app')
  app.innerHTML = ''
  const wrap = document.createElement('div')
  wrap.className = 'auth-wrap'
  wrap.innerHTML = `
    <div class="auth-left">
      <div class="auth-brand">
        ${LOGO_SVG(32, 'display:block;flex-shrink:0')}
        <span class="auth-brand-name">Kuteos</span>
      </div>
      <div class="auth-intro">
        <h1 class="auth-intro-headline">One place<br>for your<br>whole life.</h1>
        <p class="auth-intro-sub">Kuteos is a personal life organiser built around the way you actually think. Tasks, reading, journal, calendar, guests and news — everything in one quiet, focused space that follows you across every device.</p>
        <div class="auth-features">
          <div class="auth-feature"><span class="auth-feature-icon">📋</span><div><strong>Tasks</strong><span>Organised by life area and priority</span></div></div>
          <div class="auth-feature"><span class="auth-feature-icon">📚</span><div><strong>Reading List</strong><span>Books and saved articles in one place</span></div></div>
          <div class="auth-feature"><span class="auth-feature-icon">📔</span><div><strong>Journal</strong><span>Daily notes with mood tracking</span></div></div>
          <div class="auth-feature"><span class="auth-feature-icon">📅</span><div><strong>Calendar</strong><span>See everything with a due date at a glance</span></div></div>
          <div class="auth-feature"><span class="auth-feature-icon">📰</span><div><strong>News</strong><span>RSS feeds from any source you choose</span></div></div>
          <div class="auth-feature"><span class="auth-feature-icon">☁️</span><div><strong>Sync</strong><span>Every change saved instantly across devices</span></div></div>
        </div>
      </div>
    </div>

    <div class="auth-right">
      <div class="auth-card">

        <!-- Brand header -->
        <div class="auth-card-brand">
          <div class="auth-card-brand-name">Kuteos</div>
          <div class="auth-card-brand-tagline">life organiser</div>
        </div>

        <!-- Tabs -->
        <div class="auth-tabs">
          <button class="auth-tab active" id="tabLogin">Sign in</button>
          <button class="auth-tab" id="tabSignup">Create account</button>
        </div>

        <!-- Sign in form -->
        <form class="auth-form" id="formLogin" autocomplete="on" novalidate>
          <div class="auth-field">
            <label class="auth-label" for="loginEmail">Email</label>
            <input class="auth-input" type="email" id="loginEmail" placeholder="you@example.com" autocomplete="email" />
          </div>
          <div class="auth-field">
            <div class="auth-label-row">
              <label class="auth-label" for="loginPassword">Password</label>
              <button type="button" class="auth-link" id="forgotBtn">Forgot password?</button>
            </div>
            <div class="auth-input-wrap">
              <input class="auth-input" type="password" id="loginPassword" placeholder="••••••••" autocomplete="current-password" />
              <button type="button" class="auth-eye" id="eyeLogin" title="Show password">👁</button>
            </div>
          </div>
          <p class="auth-msg" id="loginMsg"></p>
          <button type="submit" class="auth-submit" id="loginSubmit">Sign in</button>
        </form>

        <!-- Sign up form -->
        <form class="auth-form auth-form--hidden" id="formSignup" autocomplete="on" novalidate>
          <div class="auth-field">
            <label class="auth-label" for="signupEmail">Email</label>
            <input class="auth-input" type="email" id="signupEmail" placeholder="you@example.com" autocomplete="email" />
          </div>
          <div class="auth-field">
            <label class="auth-label" for="signupPassword">Password</label>
            <div class="auth-input-wrap">
              <input class="auth-input" type="password" id="signupPassword" placeholder="At least 6 characters" autocomplete="new-password" />
              <button type="button" class="auth-eye" id="eyeSignup" title="Show password">👁</button>
            </div>
            <div class="auth-strength" id="strengthBar">
              <div class="auth-strength-fill" id="strengthFill"></div>
            </div>
            <span class="auth-strength-label" id="strengthLabel"></span>
          </div>
          <div class="auth-field">
            <label class="auth-label" for="signupConfirm">Confirm password</label>
            <input class="auth-input" type="password" id="signupConfirm" placeholder="••••••••" autocomplete="new-password" />
          </div>
          <p class="auth-msg" id="signupMsg"></p>
          <button type="submit" class="auth-submit" id="signupSubmit">Create account</button>
          <p class="auth-terms">By creating an account you agree to our <a href="#" class="auth-link">Terms</a> and <a href="#" class="auth-link">Privacy Policy</a>.</p>
        </form>

        <!-- Forgot password form -->
        <form class="auth-form auth-form--hidden" id="formReset" novalidate>
          <p class="auth-reset-info">Enter your email and we'll send you a link to reset your password.</p>
          <div class="auth-field">
            <label class="auth-label" for="resetEmail">Email</label>
            <input class="auth-input" type="email" id="resetEmail" placeholder="you@example.com" autocomplete="email" />
          </div>
          <p class="auth-msg" id="resetMsg"></p>
          <button type="submit" class="auth-submit" id="resetSubmit">Send reset link</button>
          <button type="button" class="auth-back" id="backToLogin">← Back to sign in</button>
        </form>

      </div>
      <p class="auth-footer">Your data is encrypted and synced securely.</p>
    </div>
  `
  app.appendChild(wrap)

  const $ = (sel) => wrap.querySelector(sel)
  const tabLogin = $('#tabLogin')
  const tabSignup = $('#tabSignup')
  const formLogin = $('#formLogin')
  const formSignup = $('#formSignup')
  const formReset = $('#formReset')
  const loginEmail = $('#loginEmail')
  const loginPassword = $('#loginPassword')
  const loginMsg = $('#loginMsg')
  const loginSubmit = $('#loginSubmit')
  const signupEmail = $('#signupEmail')
  const signupPassword = $('#signupPassword')
  const signupConfirm = $('#signupConfirm')
  const signupMsg = $('#signupMsg')
  const signupSubmit = $('#signupSubmit')
  const strengthFill = $('#strengthFill')
  const strengthLabel = $('#strengthLabel')
  const resetEmail = $('#resetEmail')
  const resetMsg = $('#resetMsg')
  const resetSubmit = $('#resetSubmit')

  function showForm(which) {
    formLogin.classList.toggle('auth-form--hidden', which !== 'login')
    formSignup.classList.toggle('auth-form--hidden', which !== 'signup')
    formReset.classList.toggle('auth-form--hidden', which !== 'reset')
    tabLogin.classList.toggle('active', which === 'login')
    tabSignup.classList.toggle('active', which === 'signup')
    $('.auth-tabs').classList.toggle('auth-tabs--hidden', which === 'reset')
  }
  tabLogin.onclick = () => showForm('login')
  tabSignup.onclick = () => showForm('signup')
  $('#forgotBtn').onclick = () => showForm('reset')
  $('#backToLogin').onclick = () => showForm('login')

  function togglePasswordVisibility(input, button) {
    const hidden = input.type === 'password'
    input.type = hidden ? 'text' : 'password'
    button.textContent = hidden ? '🙈' : '👁'
  }
  $('#eyeLogin').onclick = () => togglePasswordVisibility(loginPassword, $('#eyeLogin'))
  $('#eyeSignup').onclick = () => togglePasswordVisibility(signupPassword, $('#eyeSignup'))

  signupPassword.addEventListener('input', () => {
    const pw = signupPassword.value
    let score = 0
    if (pw.length >= 6) score++
    if (pw.length >= 10) score++
    if (/[A-Z]/.test(pw)) score++
    if (/[0-9]/.test(pw)) score++
    if (/[^A-Za-z0-9]/.test(pw)) score++
    strengthFill.style.width = STRENGTH_WIDTH[score]
    strengthFill.style.background = STRENGTH_COLOR[score]
    strengthLabel.textContent = STRENGTH_LABEL[score]
    strengthLabel.style.color = STRENGTH_COLOR[score]
  })

  function showMsg(el, text, isError = true) {
    el.textContent = text
    el.className = 'auth-msg ' + (isError ? 'auth-msg--error' : 'auth-msg--ok')
  }
  function clearMsg(el) {
    el.textContent = ''
    el.className = 'auth-msg'
  }
  function setBusy(button, busy, label) {
    button.disabled = busy
    button.textContent = busy ? 'Please wait…' : label
  }

  formLogin.onsubmit = async (e) => {
    e.preventDefault()
    clearMsg(loginMsg)
    const email = loginEmail.value.trim()
    const password = loginPassword.value
    if (!email || !password) return showMsg(loginMsg, 'Please fill in all fields')
    setBusy(loginSubmit, true, 'Sign in')
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) {
      showMsg(loginMsg, error.message === 'Invalid login credentials' ? 'Incorrect email or password.' : error.message)
      setBusy(loginSubmit, false, 'Sign in')
    }
  }

  formSignup.onsubmit = async (e) => {
    e.preventDefault()
    clearMsg(signupMsg)
    const email = signupEmail.value.trim()
    const password = signupPassword.value
    const confirm = signupConfirm.value
    if (!email || !password) return showMsg(signupMsg, 'Please fill in all fields')
    if (password.length < 6) return showMsg(signupMsg, 'Password must be at least 6 characters')
    if (password !== confirm) return showMsg(signupMsg, 'Passwords do not match')
    setBusy(signupSubmit, true, 'Create account')
    const { error } = await supabase.auth.signUp({ email, password })
    if (error) {
      showMsg(signupMsg, error.message)
      setBusy(signupSubmit, false, 'Create account')
    } else {
      showMsg(signupMsg, 'Account created! Check your email to confirm, then sign in.', false)
      setBusy(signupSubmit, false, 'Create account')
      setTimeout(() => showForm('login'), 3000)
    }
  }

  formReset.onsubmit = async (e) => {
    e.preventDefault()
    clearMsg(resetMsg)
    const email = resetEmail.value.trim()
    if (!email) return showMsg(resetMsg, 'Please enter your email')
    setBusy(resetSubmit, true, 'Send reset link')
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
    if (error) showMsg(resetMsg, error.message)
    else showMsg(resetMsg, 'Reset link sent! Check your inbox.', false)
    setBusy(resetSubmit, false, 'Send reset link')
  }

  loginEmail.addEventListener('keydown', (e) => e.key === 'Enter' && loginPassword.focus())
  signupEmail.addEventListener('keydown', (e) => e.key === 'Enter' && signupPassword.focus())
  signupPassword.addEventListener('keydown', (e) => e.key === 'Enter' && signupConfirm.focus())
  loginEmail.focus()
}
