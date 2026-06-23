// File: js/auth-nav.js
// Shared across every page: lights up the auth-nav (Sign Up/Log In vs Logout)
// and marks the active nav link based on the current file name.
(function () {
    function initAuthNav() {
        const token = localStorage.getItem('fitflex_token');
        const authNav = document.querySelector('.auth-nav');
        if (!authNav) return;

        if (token) {
            authNav.innerHTML = `
        <a href="edit_profile.html">Profile</a>
        <button id="logout-btn" class="logout-btn">Log out</button>
      `;
            document.getElementById('logout-btn').addEventListener('click', logout);
        } else {
            authNav.innerHTML = `
        <a href="login_page.html">Log In</a>
        <a href="signup_page.html" class="btn-accent">Sign Up</a>
      `;
        }
    }

    function markActiveNav() {
        const current = window.location.pathname.split('/').pop() || 'home_page.html';
        document.querySelectorAll('.main-nav a').forEach(a => {
            if (a.getAttribute('href') === current) a.classList.add('active');
        });
    }

    window.logout = function logout() {
        localStorage.removeItem('fitflex_token');
        window.location.href = '/login_page.html';
    };

    // Redirects unauthenticated users away from pages that require a login.
    // Call from a page's own script as: requireAuth();
    window.requireAuth = function requireAuth() {
        const token = localStorage.getItem('fitflex_token');
        if (!token) {
            window.location.href = '/login_page.html';
            return null;
        }
        return token;
    };

    document.addEventListener('DOMContentLoaded', function () {
        initAuthNav();
        markActiveNav();
    });
})();
