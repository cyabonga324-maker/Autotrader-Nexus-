document.addEventListener('DOMContentLoaded', () => {
  const toggle = document.getElementById('navToggle');
  const links = document.getElementById('navLinks');
  if (toggle && links) {
    toggle.addEventListener('click', () => {
      const open = links.classList.toggle('open');
      toggle.setAttribute('aria-expanded', String(open));
    });
  }

  const modeBtn = document.getElementById('modeBtn');
  const modeIcon = document.getElementById('modeIcon');
  if (modeBtn) {
    modeBtn.addEventListener('click', () => {
      const light = document.body.classList.toggle('light-mode');
      if (modeIcon) modeIcon.className = light ? 'bi bi-moon-stars' : 'bi bi-sun';
    });
  }

  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    });
  }, { threshold: 0.1 });
  document.querySelectorAll('.reveal').forEach((el) => io.observe(el));

  const logo = document.querySelector('.logo-3d img');
  if (logo) {
    let dragging = false, startX = 0, rot = 0;
    logo.addEventListener('pointerdown', (e) => { dragging = true; startX = e.clientX; logo.setPointerCapture(e.pointerId); });
    logo.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      rot += (e.clientX - startX) * 0.8;
      startX = e.clientX;
      logo.style.transform = `perspective(500px) rotateY(${rot}deg)`;
    });
    logo.addEventListener('pointerup', () => { dragging = false; });
  }
});
