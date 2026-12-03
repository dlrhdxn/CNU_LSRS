document.addEventListener('DOMContentLoaded', () => {
    const message = document.getElementById('admin-message');
    const showError = (error) => {
        message.textContent = error.message;
        message.classList.add('error-message');
    };
    const request = async (action) => {
        message.textContent = '';
        message.classList.remove('error-message');
        try {
            await action();
        } catch (error) {
            showError(error);
        }
    };
    const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[char]);
    const formatDateTime = (value) => value ? new Date(value).toLocaleString('ko-KR') : '-';

    async function loadDashboard() {
        const dashboard = await api('/api/admin/seats');
        const metrics = [
            ['현재 이용 인원', `${dashboard.currentUsers}명`],
            ['잔여 좌석', `${dashboard.remainingSeats}석`],
            ['체크인 대기', `${dashboard.checkInPendingSeats}석`],
            ['가동률', `${dashboard.utilizationRate}%`]
        ];
        document.getElementById('dashboard-metrics').innerHTML = metrics
            .map(([label, value]) => `<article class="metric"><span>${label}</span><strong>${value}</strong></article>`)
            .join('');
        document.getElementById('seat-grid').innerHTML = dashboard.seats.map((seat) => `
            <article class="seat-card seat-${seat.status.toLowerCase()}">
                <strong>${escapeHtml(seat.seatCode)}</strong>
                <span>${seatStatusLabel(seat.status)}</span>
                ${seat.studentNo ? `<small>${escapeHtml(seat.studentNo)}</small>` : ''}
            </article>`).join('');
    }

    function seatStatusLabel(status) {
        return {
            AVAILABLE: '예약 가능',
            IN_USE: '사용 중',
            CHECK_IN_PENDING: '체크인 대기',
            UNAVAILABLE: '사용 불가'
        }[status] || status;
    }

    async function loadStudents(studentNo = '') {
        const query = studentNo ? `?studentNo=${encodeURIComponent(studentNo)}` : '';
        const students = await api(`/api/admin/users${query}`);
        const tbody = document.getElementById('student-results');
        tbody.innerHTML = students.map((student) => `
            <tr>
                <td>${student.userId}</td>
                <td>${escapeHtml(student.studentNo)}</td>
                <td>${escapeHtml(student.role)} · ${escapeHtml(student.accountStatus)}</td>
                <td>
                    <select class="user-role" aria-label="${escapeHtml(student.studentNo)} 역할">
                        ${['STUDENT', 'ADMIN', 'KIOSK'].map((role) =>
                            `<option value="${role}" ${role === student.role ? 'selected' : ''}>${role}</option>`
                        ).join('')}
                    </select>
                    <button type="button" class="button secondary update-role"
                        data-user-id="${student.userId}">역할 변경</button>
                </td>
                <td>${student.noShowCount}
                    ${student.role === 'STUDENT' ? `<button type="button" class="button secondary reset-no-show"
                        data-user-id="${student.userId}">횟수 초기화</button>` : ''}
                </td>
                <td>${student.restricted ? `제한 중 (${escapeHtml(formatDateTime(student.restrictionUntil))})` : '정상'}</td>
                <td>${student.currentReservations.map((reservation) => `
                    <div class="history-entry">
                        ${escapeHtml(reservation.seatCode)} · ${escapeHtml(reservation.status)}
                        · ${escapeHtml(formatDateTime(reservation.startAt))}
                        ${['RESERVED', 'CHECKED_IN'].includes(reservation.status)
                            ? `<button type="button" class="button secondary cancel-reservation"
                                data-reservation-id="${reservation.reservationId}">강제 취소</button>` : ''}
                    </div>`).join('')}
                    ${student.currentReservations.length ? '' : '<span>없음</span>'}
                </td>
                <td>
                    ${student.role === 'STUDENT' ? `
                        <input type="datetime-local" class="restriction-until"
                            aria-label="${escapeHtml(student.studentNo)} 제한 해제 시각">
                        <button type="button" class="button secondary update-restriction"
                            data-user-id="${student.userId}" data-restricted="true">제한 설정</button>
                        <button type="button" class="button secondary update-restriction"
                            data-user-id="${student.userId}" data-restricted="false">제한 해제</button>` : ''}
                </td>
            </tr>`).join('');
        if (students.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8">조회된 사용자가 없습니다.</td></tr>';
        }
    }

    async function loadPolicies() {
        const settings = await api('/api/admin/policies');
        const normal = settings.normal;
        document.getElementById('policy-summary').innerHTML = `
            <p>평상시: 오늘부터 ${normal.bookingDays}일 이내, 최대 ${normal.maxHours}시간</p>
            <p>시험기간: 오늘부터 ${settings.examBookingDays}일 이내, 최대 ${settings.examMaxHours}시간</p>
            <ul>${settings.exams.map((exam) => `<li>${escapeHtml(exam.startDate)} ~ ${escapeHtml(exam.endDate)}</li>`).join('')}</ul>
            ${settings.exams.length ? '' : '<p>설정된 시험기간이 없습니다.</p>'}`;
        document.getElementById('clear-exam-policy').disabled = settings.exams.length === 0;
        const activeExam = settings.exams[0];
        if (activeExam) {
            document.getElementById('exam-start-date').value = activeExam.startDate;
            document.getElementById('exam-end-date').value = activeExam.endDate;
        } else {
            document.getElementById('exam-start-date').value = '';
            document.getElementById('exam-end-date').value = '';
        }
    }

    document.getElementById('student-search-form').addEventListener('submit', (event) => {
        event.preventDefault();
        request(() => loadStudents(document.getElementById('student-no').value.trim()));
    });

    const cancellationDialog = document.getElementById('force-cancel-dialog');
    const cancellationForm = document.getElementById('force-cancel-form');
    let cancellationReservationId = null;

    document.getElementById('student-results').addEventListener('click', (event) => {
        const restrictionButton = event.target.closest('.update-restriction');
        const resetNoShowButton = event.target.closest('.reset-no-show');
        const roleButton = event.target.closest('.update-role');
        const cancelButton = event.target.closest('.cancel-reservation');
        if (restrictionButton) {
            request(async () => {
                const row = restrictionButton.closest('tr');
                const restricted = restrictionButton.dataset.restricted === 'true';
                const localDate = row.querySelector('.restriction-until').value;
                await api(`/api/admin/${restrictionButton.dataset.userId}/restriction`, {
                    method: 'PATCH',
                    body: {
                        restricted,
                        restrictionUntil: restricted && localDate ? `${localDate}:00` : null
                    }
                });
                await loadStudents(document.getElementById('student-no').value.trim());
                await loadDashboard();
            });
        } else if (resetNoShowButton) {
            request(async () => {
                await api(`/api/admin/${resetNoShowButton.dataset.userId}/no-show-count`, {
                    method: 'PATCH'
                });
                await loadStudents(document.getElementById('student-no').value.trim());
                message.textContent = '노쇼 횟수를 초기화했습니다.';
            });
        } else if (roleButton) {
            request(async () => {
                const row = roleButton.closest('tr');
                const role = row.querySelector('.user-role').value;
                await api(`/api/admin/${roleButton.dataset.userId}/role`, {
                    method: 'PATCH',
                    body: { role }
                });
                await loadStudents(document.getElementById('student-no').value.trim());
                message.textContent = '사용자 역할을 변경했습니다.';
            });
        } else if (cancelButton) {
            cancellationReservationId = cancelButton.dataset.reservationId;
            const row = cancelButton.closest('tr');
            const studentNo = row.cells[1].textContent;
            document.getElementById('force-cancel-reservation').textContent =
                `${studentNo} 학생의 예약 ${cancellationReservationId}번을 취소합니다.`;
            document.getElementById('force-cancel-reason').value = 'FACILITY_INSPECTION';
            document.getElementById('force-cancel-penalty').checked = false;
            cancellationDialog.showModal();
        }
    });

    document.getElementById('force-cancel-dismiss').addEventListener('click', () => {
        cancellationDialog.close();
    });

    cancellationForm.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!cancellationReservationId) return;
        request(async () => {
            await api(`/api/admin/reservations/${encodeURIComponent(cancellationReservationId)}/cancel`, {
                method: 'POST',
                body: {
                    reason: document.getElementById('force-cancel-reason').value,
                    applyNoShowPenalty: document.getElementById('force-cancel-penalty').checked
                }
            });
            cancellationDialog.close();
            cancellationReservationId = null;
            message.textContent = '예약을 강제 취소했습니다.';
            await loadStudents(document.getElementById('student-no').value.trim());
            await loadDashboard();
        });
    });

    document.getElementById('statistics-form').addEventListener('submit', (event) => {
        event.preventDefault();
        request(async () => {
            const startAt = document.getElementById('statistics-start').value;
            const endAt = document.getElementById('statistics-end').value;
            if (!startAt || !endAt) {
                throw new Error('통계 조회 시각을 입력해 주세요.');
            }
            const minuteIsThirtyMinuteAligned = (value) => {
                const time = value.split('T')[1] || '';
                const minute = Number(time.split(':')[1]);
                return Number.isFinite(minute) && minute % 30 === 0;
            };
            if (!minuteIsThirtyMinuteAligned(startAt) || !minuteIsThirtyMinuteAligned(endAt)) {
                throw new Error('통계 시작 및 종료 시각은 30분 단위여야 합니다.');
            }
            const query = new URLSearchParams({ startAt, endAt });
            const statistics = await api(`/api/admin/statistics?${query}`);
            document.getElementById('statistics-average').textContent =
                `전체 평균 가동률: ${statistics.averageUtilizationRate}%`;
            const cumulativeReservations = statistics.points.length
                ? statistics.points.at(-1).cumulativeReservationCount
                : 0;
            document.getElementById('statistics-cumulative-reservations').textContent =
                `누적 예약수: ${cumulativeReservations}건`;
            drawStatisticsChart(statistics);
        });
    });

    document.getElementById('statistics-excel').addEventListener('click', () => {
        request(async () => {
            const startAt = document.getElementById('statistics-start').value;
            const endAt = document.getElementById('statistics-end').value;
            if (!startAt || !endAt) throw new Error('통계 조회 시각을 입력해 주세요.');
            const query = new URLSearchParams({ startAt, endAt });
            window.location.assign(`/api/admin/statistics/excel?${query}`);
        });
    });

    document.getElementById('policy-form').addEventListener('submit', (event) => {
        event.preventDefault();
        request(async () => {
            await api('/api/admin/policies', {
                method: 'PUT',
                body: {
                    startDate: document.getElementById('exam-start-date').value,
                    endDate: document.getElementById('exam-end-date').value
                }
            });
            await loadPolicies();
            message.textContent = '시험기간 정책을 저장했습니다.';
        });
    });

    document.getElementById('clear-exam-policy').addEventListener('click', () => {
        request(async () => {
            await api('/api/admin/policies/exam', { method: 'DELETE' });
            await loadPolicies();
            message.textContent = '시험기간 정책을 해제했습니다. 기존 예약은 변경되지 않습니다.';
        });
    });

    request(async () => {
        await Promise.all([loadDashboard(), loadStudents(), loadPolicies()]);
    });
    const now = new Date();
    const yesterday = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const toLocalInput = (date) => {
        const aligned = new Date(date);
        aligned.setSeconds(0, 0);
        aligned.setMinutes(aligned.getMinutes() < 30 ? 0 : 30);
        const local = new Date(aligned.getTime() - aligned.getTimezoneOffset() * 60_000);
        return local.toISOString().slice(0, 16);
    };
    document.getElementById('statistics-end').value = toLocalInput(now);
    document.getElementById('statistics-start').value = toLocalInput(yesterday);
    window.setInterval(() => request(loadDashboard), 10_000);

    let statisticsChartState = null;

    function drawStatisticsChart(statistics) {
        const canvas = document.getElementById('statistics-chart');
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.max(320, rect.width) * dpr;
        canvas.height = 320 * dpr;
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        const width = canvas.width / dpr;
        const height = canvas.height / dpr;
        const margin = { left: 56, right: 56, top: 20, bottom: 48 };
        const plotWidth = width - margin.left - margin.right;
        const plotHeight = height - margin.top - margin.bottom;
        const fullStart = new Date(statistics.startAt).getTime();
        const fullEnd = new Date(statistics.endAt).getTime();
        const state = statisticsChartState && statisticsChartState.statistics === statistics
            ? statisticsChartState
            : { statistics, visibleStart: fullStart, visibleEnd: fullEnd };
        statisticsChartState = state;

        const points = statistics.points;
        const x = (timestamp) => margin.left + ((timestamp - state.visibleStart)
            / (state.visibleEnd - state.visibleStart)) * plotWidth;
        const yUtil = (value) => margin.top + (1 - value / 100) * plotHeight;

        ctx.clearRect(0, 0, width, height);
        ctx.font = '12px sans-serif';
        ctx.textAlign = 'right';
        ctx.strokeStyle = '#d9dde3';
        ctx.fillStyle = '#4b5563';

        for (let i = 0; i <= 5; i++) {
            const utilization = i * 20;
            const y = yUtil(utilization);
            ctx.beginPath();
            ctx.moveTo(margin.left, y);
            ctx.lineTo(width - margin.right, y);
            ctx.stroke();
            ctx.fillText(`${utilization}%`, margin.left - 8, y + 4);
        }

        ctx.textAlign = 'center';
        ctx.fillStyle = '#4b5563';
        ctx.fillText('가동률(%)', margin.left, 12);

        const visiblePoints = points.filter((point) => {
            const timestamp = new Date(point.bucketStart).getTime();
            return timestamp >= state.visibleStart && timestamp <= state.visibleEnd;
        });

        ctx.beginPath();
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 2.5;
        visiblePoints.forEach((point, index) => {
            const px = x(new Date(point.bucketStart).getTime());
            const py = yUtil(point.utilizationRate);
            if (index === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
        });
        ctx.stroke();

        visiblePoints.forEach((point) => {
            const px = x(new Date(point.bucketStart).getTime());
            ctx.beginPath();
            ctx.fillStyle = '#2563eb';
            ctx.arc(px, yUtil(point.utilizationRate), 3, 0, Math.PI * 2);
            ctx.fill();
        });

        ctx.textAlign = 'center';
        ctx.fillStyle = '#4b5563';
        const labelCount = Math.min(8, visiblePoints.length);
        for (let i = 0; i < labelCount; i++) {
            const index = labelCount === 1 ? 0 : Math.round(i * (visiblePoints.length - 1) / (labelCount - 1));
            const point = visiblePoints[index];
            if (!point) continue;
            ctx.fillText(formatDateTime(point.bucketStart).replace(/년 |월 |일 /g, ' ').replace(/ 오전| 오후/g, ''),
                x(new Date(point.bucketStart).getTime()), height - 20);
        }
        ctx.fillText('시간', width / 2, height - 4);

        canvas.onwheel = (event) => {
            event.preventDefault();
            const rect = canvas.getBoundingClientRect();
            const ratio = (event.clientX - rect.left - margin.left) / plotWidth;
            const anchor = state.visibleStart + Math.max(0, Math.min(1, ratio)) * (state.visibleEnd - state.visibleStart);
            const currentRange = state.visibleEnd - state.visibleStart;
            const scale = event.deltaY < 0 ? 0.75 : 1.333333;
            let nextRange = currentRange * scale;
            nextRange = Math.max(30 * 60 * 1000, Math.min(fullEnd - fullStart, nextRange));
            let nextStart = anchor - (anchor - state.visibleStart) * (nextRange / currentRange);
            if (nextStart < fullStart) nextStart = fullStart;
            if (nextStart + nextRange > fullEnd) nextStart = fullEnd - nextRange;
            state.visibleStart = nextStart;
            state.visibleEnd = nextStart + nextRange;
            drawStatisticsChart(statistics);
        };
    }

});
