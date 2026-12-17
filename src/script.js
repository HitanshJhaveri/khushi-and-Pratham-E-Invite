(function () {
      const inviteFrame = document.getElementById('inviteFrame');
      const gateTriggerArea = document.getElementById('gateTriggerArea');
      const scrollContainer = document.getElementById('scrollContainer');
      const scrollBadgeBtn = document.getElementById('scrollBadgeBtn');
      const slides = Array.from(scrollContainer.querySelectorAll('.scroll-slide'));

      const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const AUTO_SCROLL_PX_PER_SEC = 50;
      const AUTO_RESUME_DELAY_MS = 1500;

      let isOpen = false;
      let autoScrollActive = false;
      let isUserTouching = false;
      let isRsvpFocused = false;
      let audioCtx = null;
      let unlockTimer = null;
      let crestHideTimer = null;
      let autoStartTimer = null;
      let resumeTimer = null;
      let scrollRafId = null;
      let lastScrollTs = 0;
      let exactScrollTop = 0;

      function prepareLineByLineReveal() {
        slides.forEach(function (slide) {
          const layer = slide.querySelector('.slide-text-layer');
          if (!layer) return;
          const items = Array.from(
            layer.querySelectorAll('p, .ornament-rule, .rsvp-countdown, .couple-name-primary, .couple-amp, .rsvp-input, .rsvp-btn, .blessings-emblem')
          );
          const seen = [];
          items.forEach(function (el) {
            if (seen.indexOf(el) === -1 && !el.classList.contains('rsvp-feedback')) {
              seen.push(el);
            }
          });
          const stepMs = seen.length > 20 ? 85 : (seen.length > 9 ? 130 : 210);
          seen.forEach(function (el, idx) {
            el.classList.add('reveal-line');
            el.style.setProperty('--line-delay', (idx * stepMs) + 'ms');
          });
        });
      }

      function syncFrameHeight() {
        if (isRsvpFocused) return;
        const h = inviteFrame.clientHeight || (window.visualViewport ? window.visualViewport.height : window.innerHeight);
        const w = inviteFrame.clientWidth || Math.min(window.innerWidth, 430);
        if (h > 0) inviteFrame.style.setProperty('--frame-h', Math.round(h) + 'px');
        if (w > 0) inviteFrame.style.setProperty('--frame-w', Math.round(w) + 'px');
      }
      window.addEventListener('orientationchange', function () {
        setTimeout(syncFrameHeight, 150);
      });

      const bgMusic = document.getElementById('bgWeddingMusic');
      const MUSIC_TARGET_VOL = 0.85;
      let musicStarted = false;
      let fadeIntervalId = null;

      function fadeInMusic(durationMs) {
        if (!bgMusic) return;
        if (fadeIntervalId) {
          clearInterval(fadeIntervalId);
          fadeIntervalId = null;
        }
        const steps = Math.max(1, Math.round(durationMs / 60));
        let step = 0;
        try {
          bgMusic.volume = 0;
        } catch (err) {
          return;
        }
        fadeIntervalId = setInterval(function () {
          step += 1;
          const v = Math.min(MUSIC_TARGET_VOL, (step / steps) * MUSIC_TARGET_VOL);
          try {
            bgMusic.volume = v;
          } catch (err) {
            clearInterval(fadeIntervalId);
            fadeIntervalId = null;
            return;
          }
          if (step >= steps) {
            clearInterval(fadeIntervalId);
            fadeIntervalId = null;
          }
        }, 60);
      }

      function startWeddingMusic() {
        if (!bgMusic || musicStarted) return;
        musicStarted = true;
        try {
          bgMusic.currentTime = 0;
          bgMusic.volume = MUSIC_TARGET_VOL;
          const playPromise = bgMusic.play();
          if (playPromise && typeof playPromise.catch === 'function') {
            playPromise.catch(function () {});
          }
        } catch (err) {
        }
      }

      if (bgMusic) {
        bgMusic.addEventListener('ended', function () {
          if (!musicStarted) return;
          setTimeout(function () {
            if (!musicStarted) return;
            try {
              bgMusic.currentTime = 0;
              bgMusic.volume = 0;
              const p = bgMusic.play();
              if (p && typeof p.catch === 'function') {
                p.catch(function () {});
              }
              fadeInMusic(1000);
            } catch (err) {
            }
          }, 120);
        });
      }

      function updateSlideVisibility() {
        const containerRect = scrollContainer.getBoundingClientRect();
        const slideTriggerLine = containerRect.bottom - containerRect.height * 0.14;
        const textTriggerLine = containerRect.bottom - containerRect.height * 0.56;
        slides.forEach(function (slide) {
          const r = slide.getBoundingClientRect();
          if (r.top < slideTriggerLine) {
            slide.classList.add('is-visible');
          }
          if (r.top < textTriggerLine && r.bottom > containerRect.top + containerRect.height * 0.15) {
            slide.classList.add('is-text-revealed');
          } else if (r.top > containerRect.bottom + 40 || r.bottom < containerRect.top - 40) {
            slide.classList.remove('is-text-revealed');
          }
          const inView = r.bottom > containerRect.top - 60 && r.top < containerRect.bottom + 60;
          slide.classList.toggle('is-in-view', inView);
        });
        const bfBridge = document.getElementById('bfBridgeLayer');
        if (bfBridge && slides.length >= 2) {
          const bridgeVisible = slides[0].classList.contains('is-in-view') || slides[1].classList.contains('is-in-view');
          bfBridge.classList.toggle('is-in-view', bridgeVisible);
        }
        inviteFrame.classList.toggle('is-scrolled', scrollContainer.scrollTop > 40);
      }

      function pauseAutoScroll() {
        autoScrollActive = false;
        if (scrollRafId) {
          cancelAnimationFrame(scrollRafId);
          scrollRafId = null;
        }
      }

      function scheduleAutoResume() {
        if (resumeTimer) clearTimeout(resumeTimer);
        if (!isOpen || prefersReducedMotion || isRsvpFocused) return;
        resumeTimer = setTimeout(function () {
          if (!isOpen || isUserTouching || isRsvpFocused || prefersReducedMotion) return;
          const maxScroll = scrollContainer.scrollHeight - scrollContainer.clientHeight;
          if (scrollContainer.scrollTop < maxScroll - 2) {
            startAutoScroll();
          }
        }, AUTO_RESUME_DELAY_MS);
      }

      function stepAutoScroll(ts) {
        if (!autoScrollActive || !isOpen || isUserTouching) {
          scrollRafId = null;
          return;
        }
        const dt = lastScrollTs ? Math.min(0.05, (ts - lastScrollTs) / 1000) : 0.016;
        lastScrollTs = ts;

        const maxScroll = scrollContainer.scrollHeight - scrollContainer.clientHeight;
        if (exactScrollTop >= maxScroll - 1) {
          scrollContainer.scrollTop = maxScroll;
          updateSlideVisibility();
          pauseAutoScroll();
          return;
        }

        if (Math.abs(scrollContainer.scrollTop - exactScrollTop) > 4) {
          pauseAutoScroll();
          scheduleAutoResume();
          return;
        }
        exactScrollTop += AUTO_SCROLL_PX_PER_SEC * dt;
        scrollContainer.scrollTop = Math.round(exactScrollTop);
        updateSlideVisibility();
        scrollRafId = requestAnimationFrame(stepAutoScroll);
      }

      function startAutoScroll() {
        if (!isOpen || prefersReducedMotion) return;
        const maxScroll = scrollContainer.scrollHeight - scrollContainer.clientHeight;
        if (scrollContainer.scrollTop >= maxScroll - 2) return;
        exactScrollTop = scrollContainer.scrollTop;
        autoScrollActive = true;
        lastScrollTs = 0;
        if (scrollRafId) cancelAnimationFrame(scrollRafId);
        scrollRafId = requestAnimationFrame(stepAutoScroll);
      }

      scrollContainer.addEventListener('touchstart', function () {
        isUserTouching = true;
        if (resumeTimer) clearTimeout(resumeTimer);
        pauseAutoScroll();
      }, { passive: true });

      scrollContainer.addEventListener('touchend', function () {
        isUserTouching = false;
        scheduleAutoResume();
      }, { passive: true });

      scrollContainer.addEventListener('touchcancel', function () {
        isUserTouching = false;
        scheduleAutoResume();
      }, { passive: true });

      scrollContainer.addEventListener('pointerdown', function (e) {
        if (e.pointerType === 'mouse') {
          isUserTouching = true;
          if (resumeTimer) clearTimeout(resumeTimer);
          pauseAutoScroll();
        }
      }, { passive: true });

      window.addEventListener('pointerup', function (e) {
        if (e.pointerType === 'mouse' && isUserTouching) {
          isUserTouching = false;
          scheduleAutoResume();
        }
      }, { passive: true });

      scrollContainer.addEventListener('wheel', function () {
        pauseAutoScroll();
        scheduleAutoResume();
      }, { passive: true });

      scrollBadgeBtn.addEventListener('click', function () {
        if (!isOpen) return;
        pauseAutoScroll();
        const target = slides[1] ? slides[1].offsetTop : inviteFrame.clientHeight;
        scrollContainer.scrollTo({ top: target, behavior: 'smooth' });
        scheduleAutoResume();
      });

      function openGates() {
        if (isOpen) return;
        isOpen = true;
        syncFrameHeight();
        startWeddingMusic();
        scrollContainer.scrollTop = 0;
        exactScrollTop = 0;
        slides.forEach(function (slide, idx) {
          slide.classList.toggle('is-visible', idx === 0);
          slide.classList.toggle('is-text-revealed', idx === 0);
        });
        updateSlideVisibility();
        inviteFrame.classList.add('is-open');

        if (unlockTimer) clearTimeout(unlockTimer);
        if (crestHideTimer) clearTimeout(crestHideTimer);
        if (autoStartTimer) clearTimeout(autoStartTimer);
        if (resumeTimer) clearTimeout(resumeTimer);

        if (prefersReducedMotion) {
          inviteFrame.classList.add('is-showing-hero-text', 'is-scrollable');
          return;
        }

        inviteFrame.classList.add('is-showing-crest');

        unlockTimer = setTimeout(function () {
          inviteFrame.classList.add('is-scrollable');
          updateSlideVisibility();
        }, 1800);

        crestHideTimer = setTimeout(function () {
          if (!isOpen) return;
          inviteFrame.classList.remove('is-showing-crest');
          setTimeout(function () {
            if (!isOpen) return;
            inviteFrame.classList.add('is-showing-hero-text');
          }, 900);
        }, 4400);

        autoStartTimer = setTimeout(function () {
          if (isOpen && !isUserTouching) {
            inviteFrame.classList.remove('is-showing-crest');
            inviteFrame.classList.add('is-showing-hero-text', 'is-scrollable');
            startAutoScroll();
          }
        }, 9500);
      }

      document.addEventListener('visibilitychange', function () {
        if (!document.hidden && isOpen) {
          syncFrameHeight();
          if (!inviteFrame.classList.contains('is-showing-hero-text')) {
            inviteFrame.classList.remove('is-showing-crest');
            inviteFrame.classList.add('is-showing-hero-text', 'is-scrollable');
          }
          updateSlideVisibility();
        }
      });

      window.addEventListener('keydown', function (e) {
        if (!isOpen || isRsvpFocused) return;
        if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp', 'Space', ' '].indexOf(e.key) !== -1) {
          pauseAutoScroll();
          scheduleAutoResume();
        }
      });

      gateTriggerArea.addEventListener('click', openGates);
      gateTriggerArea.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openGates();
        }
      });

      const rsvpNameInput = document.getElementById('rsvpNameInput');
      const confirmRsvpBtn = document.getElementById('confirmRsvpBtn');
      const saveCalendarBtn = document.getElementById('saveCalendarBtn');
      const rsvpFeedback = document.getElementById('rsvpFeedback');
      const RSVP_STORAGE_KEY = 'kp_wedding_rsvp_guests_v1';
      let feedbackTimer = null;

      function showRsvpFeedback(msg) {
        if (!rsvpFeedback) return;
        rsvpFeedback.textContent = msg;
        rsvpFeedback.classList.add('is-visible');
        if (feedbackTimer) clearTimeout(feedbackTimer);
        feedbackTimer = setTimeout(function () {
          rsvpFeedback.classList.remove('is-visible');
        }, 4000);
      }

      function handleConfirmRsvp() {
        if (!rsvpNameInput) return;
        const cleaned = rsvpNameInput.value.trim().replace(/\s+/g, ' ');
        if (!cleaned) {
          showRsvpFeedback('Please enter your name to RSVP.');
          rsvpNameInput.focus();
          return;
        }
        try {
          const existing = JSON.parse(localStorage.getItem(RSVP_STORAGE_KEY) || '[]');
          const list = Array.isArray(existing) ? existing : [];
          list.unshift({ name: cleaned, at: new Date().toISOString() });
          localStorage.setItem(RSVP_STORAGE_KEY, JSON.stringify(list));
        } catch (err) {
        }
        rsvpNameInput.value = '';
        showRsvpFeedback('Thank you, ' + cleaned + '! Your RSVP is noted.');
      }

      if (rsvpNameInput) {
        rsvpNameInput.addEventListener('focus', function () {
          isRsvpFocused = true;
          if (resumeTimer) clearTimeout(resumeTimer);
          pauseAutoScroll();
        });
        rsvpNameInput.addEventListener('blur', function () {
          isRsvpFocused = false;
        });
        rsvpNameInput.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') {
            e.preventDefault();
            handleConfirmRsvp();
          }
        });
      }

      if (confirmRsvpBtn) {
        confirmRsvpBtn.addEventListener('click', function () {
          pauseAutoScroll();
          handleConfirmRsvp();
        });
      }

      if (saveCalendarBtn) {
        saveCalendarBtn.addEventListener('click', pauseAutoScroll);
      }

      const cdDaysEl = document.getElementById('cdDays');
      const cdHoursEl = document.getElementById('cdHours');
      const cdMinutesEl = document.getElementById('cdMinutes');
      const cdSecondsEl = document.getElementById('cdSeconds');
      const WEDDING_TARGET_MS = new Date('2027-02-27T09:30:00+05:30').getTime();
      let countdownIntervalId = null;

      function updateWeddingCountdown() {
        if (!cdDaysEl || !cdHoursEl || !cdMinutesEl || !cdSecondsEl) return;
        const diff = Math.max(0, WEDDING_TARGET_MS - Date.now());
        const days = Math.floor(diff / 86400000);
        const hours = Math.floor((diff % 86400000) / 3600000);
        const minutes = Math.floor((diff % 3600000) / 60000);
        const seconds = Math.floor((diff % 60000) / 1000);
        cdDaysEl.textContent = days < 10 ? '0' + days : String(days);
        cdHoursEl.textContent = String(hours).padStart(2, '0');
        cdMinutesEl.textContent = String(minutes).padStart(2, '0');
        cdSecondsEl.textContent = String(seconds).padStart(2, '0');
      }

      updateWeddingCountdown();
      if (countdownIntervalId) clearInterval(countdownIntervalId);
      countdownIntervalId = setInterval(updateWeddingCountdown, 1000);

      scrollContainer.addEventListener('scroll', updateSlideVisibility, { passive: true });
      window.addEventListener('resize', syncFrameHeight);
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) {
          pauseAutoScroll();
          if (bgMusic && !bgMusic.paused) bgMusic.pause();
        } else if (isOpen) {
          if (bgMusic && musicStarted && bgMusic.paused) {
            const p = bgMusic.play();
            if (p && typeof p.catch === 'function') p.catch(function () {});
          }
        }
      });
      const musicToggleBtn = document.getElementById('musicToggleBtn');
      if (musicToggleBtn && bgMusic) {
        musicToggleBtn.addEventListener('click', function (e) {
          e.stopPropagation();
          bgMusic.muted = !bgMusic.muted;
          musicToggleBtn.classList.toggle('is-muted', bgMusic.muted);
          musicToggleBtn.setAttribute('aria-pressed', bgMusic.muted ? 'true' : 'false');
          musicToggleBtn.setAttribute('aria-label', bgMusic.muted ? 'Unmute background music' : 'Mute background music');
        });
      }

      prepareLineByLineReveal();
      syncFrameHeight();
      updateSlideVisibility();
    })();