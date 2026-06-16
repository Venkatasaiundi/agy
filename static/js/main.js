/**
 * BigQuery Release Hub - Client Logic
 * Plain vanilla JavaScript for fetching, filtering, and Tweeting.
 */

document.addEventListener('DOMContentLoaded', () => {
    // State Management
    let allItems = [];
    let filteredItems = [];
    let currentTypeFilter = 'all';
    let currentSearchQuery = '';
    let currentSortOrder = 'newest'; // 'newest' or 'oldest'
    let selectedItemId = null;
    let lastFetchedTimestamp = null;
    
    // DOM Elements
    const feedGrid = document.getElementById('feed-grid');
    const emptyState = document.getElementById('empty-state');
    const searchInput = document.getElementById('search-input');
    const clearSearchBtn = document.getElementById('clear-search');
    const typeFilters = document.getElementById('type-filters');
    const sortSelect = document.getElementById('sort-select');
    const btnRefresh = document.getElementById('btn-refresh');
    const btnResetFilters = document.getElementById('btn-reset-filters');
    const statusText = document.getElementById('status-text');
    const statusDot = document.querySelector('.status-dot');
    
    // Stats elements
    const statTotal = document.getElementById('stat-total');
    const statFeatures = document.getElementById('stat-features');
    const statIssues = document.getElementById('stat-issues');
    const statDeprecations = document.getElementById('stat-deprecations');
    
    // Toast Notification element
    const toast = document.getElementById('toast-notification');
    const toastMessage = document.getElementById('toast-message');
    
    // Tweet Modal Elements
    const tweetModal = document.getElementById('tweet-modal');
    const modalCloseBtn = document.getElementById('modal-close-btn');
    const tweetTextarea = document.getElementById('tweet-textarea');
    const charCountEl = document.getElementById('char-count');
    const charProgressCircle = document.getElementById('char-progress-circle');
    const btnSubmitTweet = document.getElementById('btn-submit-tweet');
    
    const previewTypeBadge = document.getElementById('preview-type-badge');
    const previewDate = document.getElementById('preview-date');
    const previewContentText = document.getElementById('preview-content-text');

    // Progress Ring Setup
    const radius = charProgressCircle.r.baseVal.value;
    const circumference = radius * 2 * Math.PI;
    charProgressCircle.style.strokeDasharray = `${circumference} ${circumference}`;
    charProgressCircle.style.strokeDashoffset = circumference;

    // Initialize Page
    fetchReleaseNotes();

    // ==========================================================================
    // Fetching and Parsing Data
    // ==========================================================================
    
    async function fetchReleaseNotes(forceRefresh = false) {
        showLoadingState();
        btnRefresh.classList.add('loading');
        statusText.textContent = "Fetching release notes...";
        statusDot.className = "status-dot yellow";
        
        try {
            const url = `/api/release-notes${forceRefresh ? '?refresh=true' : ''}`;
            const response = await fetch(url);
            const res = await response.json();
            
            if (res.status === 'success' || res.status === 'warning') {
                lastFetchedTimestamp = res.last_fetched;
                allItems = processEntries(res.data);
                updateStats();
                applyFilters();
                updateSyncTimeStatus(res.source);
                
                if (res.status === 'warning') {
                    showToast(res.message, 'warning');
                } else if (forceRefresh) {
                    showToast('Release notes updated successfully!', 'success');
                }
            } else {
                throw new Error(res.message || 'Failed to fetch release notes');
            }
        } catch (error) {
            console.error('Error fetching release notes:', error);
            showToast(error.message || 'Network error occurred. Please try again.', 'error');
            statusText.textContent = "Error loading updates";
            statusDot.className = "status-dot red";
            showEmptyState(true);
        } finally {
            btnRefresh.classList.remove('loading');
        }
    }

    /**
     * Processes feed entries from Atom format into granular release note items.
     */
    function processEntries(entries) {
        let items = [];
        const parser = new DOMParser();
        
        entries.forEach(entry => {
            const doc = parser.parseFromString(entry.content, 'text/html');
            const children = Array.from(doc.body.children);
            
            // If the content does not contain HTML tags, treat the whole entry content as one update
            if (children.length === 0 && entry.content.trim().length > 0) {
                items.push({
                    id: `${entry.id}_raw`,
                    date: entry.title,
                    timestamp: new Date(entry.updated),
                    rawType: 'Announcement',
                    type: 'other',
                    html: `<p>${entry.content}</p>`,
                    text: entry.content.trim(),
                    link: entry.link || 'https://cloud.google.com/bigquery/docs/release-notes'
                });
                return;
            }
            
            let currentType = 'Announcement';
            let currentHtmlNodes = [];
            
            children.forEach(child => {
                if (child.tagName === 'H3') {
                    // Save the previous section before starting a new one
                    if (currentHtmlNodes.length > 0) {
                        items.push(createReleaseItem(entry, currentType, currentHtmlNodes));
                        currentHtmlNodes = [];
                    }
                    currentType = child.textContent.trim();
                } else {
                    currentHtmlNodes.push(child.outerHTML);
                }
            });
            
            // Push final section
            if (currentHtmlNodes.length > 0) {
                items.push(createReleaseItem(entry, currentType, currentHtmlNodes));
            }
        });
        
        return items;
    }

    function createReleaseItem(entry, rawType, htmlNodes) {
        const htmlContent = htmlNodes.join('');
        
        // Extract text summary for Twitter
        const tempDiv = document.createElement('div');
        tempDiv.innerHTML = htmlContent;
        const textContent = tempDiv.textContent || tempDiv.innerText || "";
        const cleanText = textContent.replace(/\s+/g, ' ').trim();
        
        // Normalize categories for filters
        let type = 'other';
        const typeLower = rawType.toLowerCase();
        if (typeLower.includes('feature')) {
            type = 'feature';
        } else if (typeLower.includes('issue') || typeLower.includes('fix') || typeLower.includes('bug')) {
            type = 'issue';
        } else if (typeLower.includes('deprecation')) {
            type = 'deprecation';
        }
        
        // Parse date for sorting
        const timestamp = new Date(entry.updated);
        
        // Append unique suffix to prevent duplicate DOM IDs
        const randomId = Math.random().toString(36).substr(2, 5);
        const cardId = `${entry.id.split('#')[1] || 'note'}_${type}_${randomId}`;
        
        return {
            id: cardId,
            date: entry.title,
            timestamp: timestamp,
            rawType: rawType,
            type: type,
            html: htmlContent,
            text: cleanText,
            link: entry.link || 'https://cloud.google.com/bigquery/docs/release-notes'
        };
    }

    // ==========================================================================
    // Filter and Sort Processing
    // ==========================================================================
    
    function applyFilters() {
        filteredItems = allItems.filter(item => {
            // Category Filter
            const matchesType = (currentTypeFilter === 'all' || item.type === currentTypeFilter);
            
            // Search Query Filter
            const matchesSearch = !currentSearchQuery || 
                item.text.toLowerCase().includes(currentSearchQuery) ||
                item.rawType.toLowerCase().includes(currentSearchQuery) ||
                item.date.toLowerCase().includes(currentSearchQuery);
                
            return matchesType && matchesSearch;
        });

        // Sorting
        filteredItems.sort((a, b) => {
            const timeA = a.timestamp.getTime();
            const timeB = b.timestamp.getTime();
            return currentSortOrder === 'newest' ? timeB - timeA : timeA - timeB;
        });

        renderCards();
    }

    function showLoadingState() {
        feedGrid.style.display = 'grid';
        emptyState.style.display = 'none';
        feedGrid.innerHTML = `
            <div class="skeleton-card"></div>
            <div class="skeleton-card"></div>
            <div class="skeleton-card"></div>
            <div class="skeleton-card"></div>
            <div class="skeleton-card"></div>
            <div class="skeleton-card"></div>
        `;
    }

    function showEmptyState(isError = false) {
        feedGrid.style.display = 'none';
        emptyState.style.display = 'flex';
        
        const emptyTitle = emptyState.querySelector('h3');
        const emptyDesc = emptyState.querySelector('p');
        const resetBtn = document.getElementById('btn-reset-filters');
        
        if (isError) {
            emptyTitle.textContent = "Connection Refused";
            emptyDesc.textContent = "Failed to communicate with the feed server. Make sure Python is running locally.";
            resetBtn.textContent = "Try Reconnecting";
        } else {
            emptyTitle.textContent = "No updates match your filters";
            emptyDesc.textContent = "Try clearing your search terms or choosing a different filter tab.";
            resetBtn.textContent = "Reset Filters";
        }
    }

    function renderCards() {
        if (filteredItems.length === 0) {
            showEmptyState(false);
            return;
        }
        
        feedGrid.style.display = 'grid';
        emptyState.style.display = 'none';
        feedGrid.innerHTML = '';
        
        filteredItems.forEach(item => {
            const card = document.createElement('article');
            card.className = `feed-card${selectedItemId === item.id ? ' selected' : ''}`;
            card.id = item.id;
            card.setAttribute('tabindex', '0');
            card.setAttribute('aria-label', `Release note from ${item.date}. Category: ${item.rawType}`);
            
            // Header
            const header = document.createElement('div');
            header.className = 'card-header';
            header.innerHTML = `
                <div class="card-metadata">
                    <span class="card-date">${item.date}</span>
                    <span class="type-badge ${item.type}">${item.rawType}</span>
                </div>
            `;
            card.appendChild(header);
            
            // Body
            const body = document.createElement('div');
            body.className = 'card-body';
            body.innerHTML = item.html;
            card.appendChild(body);
            
            // Footer with Tweet Button
            const footer = document.createElement('div');
            footer.className = 'card-footer';
            
            const tweetBtn = document.createElement('button');
            tweetBtn.className = 'btn btn-card-tweet';
            tweetBtn.innerHTML = `
                <svg viewBox="0 0 24 24" fill="currentColor">
                    <path d="M23.953 4.57a10 10 0 01-2.825.775 4.958 4.958 0 002.163-2.723c-.951.555-2.005.959-3.127 1.184a4.92 4.92 0 00-8.384 4.482C7.69 8.095 4.067 6.13 1.64 3.162a4.822 4.822 0 00-.666 2.475c0 1.71.87 3.213 2.188 4.096a4.904 4.904 0 01-2.228-.616v.06a4.923 4.923 0 003.946 4.827 4.996 4.996 0 01-2.212.085 4.936 4.936 0 004.604 3.417 9.867 9.867 0 01-6.102 2.105c-.39 0-.779-.023-1.17-.067a13.995 13.995 0 007.557 2.209c9.053 0 13.998-7.496 13.998-13.985 0-.21 0-.42-.015-.63A9.935 9.935 0 0024 4.59z"/>
                </svg>
                <span>Tweet</span>
            `;
            
            // Tweet click handler
            tweetBtn.addEventListener('click', (e) => {
                e.stopPropagation(); // Prevent card selection logic
                openTweetComposer(item);
            });
            
            footer.appendChild(tweetBtn);
            card.appendChild(footer);
            
            // Selection toggle on card click
            card.addEventListener('click', () => {
                toggleCardSelection(item.id);
            });
            
            // Accessibility keyboard activation
            card.addEventListener('keydown', (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleCardSelection(item.id);
                }
            });
            
            feedGrid.appendChild(card);
        });
    }

    function toggleCardSelection(id) {
        if (selectedItemId === id) {
            selectedItemId = null;
            document.getElementById(id)?.classList.remove('selected');
        } else {
            // Remove selection from previous card
            if (selectedItemId) {
                document.getElementById(selectedItemId)?.classList.remove('selected');
            }
            selectedItemId = id;
            document.getElementById(id)?.classList.add('selected');
        }
    }

    // ==========================================================================
    // Twitter Integration Logic
    // ==========================================================================
    
    function openTweetComposer(item) {
        // Pre-fill composer modal details
        previewTypeBadge.textContent = item.rawType;
        previewTypeBadge.className = `preview-type-badge ${item.type}`;
        previewDate.textContent = item.date;
        
        // Trim content description preview text
        const maxPreviewText = 140;
        previewContentText.textContent = item.text.length > maxPreviewText 
            ? item.text.substring(0, maxPreviewText) + '...' 
            : item.text;
        
        // Generate pre-compiled Tweet message
        const defaultTweet = generateDefaultTweet(item);
        tweetTextarea.value = defaultTweet;
        
        // Open Modal
        tweetModal.style.display = 'flex';
        // Add animation class slightly delayed
        setTimeout(() => {
            tweetModal.classList.add('show');
            tweetTextarea.focus();
            // Put cursor at the start or end of textarea
            tweetTextarea.setSelectionRange(0, 0);
            updateCharCounter();
        }, 10);
    }

    function closeTweetComposer() {
        tweetModal.classList.remove('show');
        setTimeout(() => {
            tweetModal.style.display = 'none';
        }, 250);
    }

    function getTweetLength(text) {
        // Twitter counts any URL as exactly 23 characters due to t.co wrapper
        const urlRegex = /https?:\/\/[^\s]+/g;
        const normalizedText = text.replace(urlRegex, "12345678901234567890123");
        
        // Use Array.from to count emojis/surrogate pairs correctly as 1 character
        return Array.from(normalizedText).length;
    }

    function generateDefaultTweet(item) {
        const typeLabel = item.rawType;
        const dateLabel = item.date;
        const hashtags = "#BigQuery #GoogleCloud";
        
        const header = `🚀 BigQuery ${typeLabel} (${dateLabel}):\n`;
        const footer = `\n\nRead more: ${item.link}\n${hashtags}`;
        
        // Compute available space for the description
        // Replace URL in the footer with 23 placeholder characters for exact calculation
        const footerMock = `\n\nRead more: 12345678901234567890123\n${hashtags}`;
        const overheadLength = Array.from(header + footerMock).length;
        
        const maxDescLength = 280 - overheadLength;
        let desc = item.text;
        
        if (desc.length > maxDescLength) {
            desc = desc.substring(0, maxDescLength - 3) + "...";
        }
        
        return `${header}${desc}${footer}`;
    }

    function updateCharCounter() {
        const text = tweetTextarea.value;
        const currentLength = getTweetLength(text);
        const limit = 280;
        const remaining = limit - currentLength;
        
        charCountEl.textContent = remaining;
        
        // Progress Circle Math
        const percent = Math.min(100, (currentLength / limit) * 100);
        const offset = circumference - (percent / 100) * circumference;
        charProgressCircle.style.strokeDashoffset = Math.max(0, offset);
        
        // Coloring classes based on limits
        if (remaining < 0) {
            charProgressCircle.style.stroke = '#ef4444'; // red
            charCountEl.className = 'char-count danger';
            btnSubmitTweet.disabled = true;
        } else if (remaining <= 20) {
            charProgressCircle.style.stroke = '#f59e0b'; // amber
            charCountEl.className = 'char-count warning';
            btnSubmitTweet.disabled = false;
        } else {
            charProgressCircle.style.stroke = '#1da1f2'; // blue
            charCountEl.className = 'char-count';
            btnSubmitTweet.disabled = false;
        }
        
        if (currentLength === 0 || text.trim() === '') {
            btnSubmitTweet.disabled = true;
        }
    }

    // Open Twitter intent window on share submit
    function submitTweet() {
        const tweetText = tweetTextarea.value;
        const encodedText = encodeURIComponent(tweetText);
        const twitterIntentUrl = `https://twitter.com/intent/tweet?text=${encodedText}`;
        
        window.open(twitterIntentUrl, '_blank', 'width=550,height=420,toolbar=no,menubar=no,scrollbars=yes');
        closeTweetComposer();
        showToast('Opened Twitter/X composer!', 'success');
    }

    // ==========================================================================
    // Event Listeners
    // ==========================================================================

    // Refresh Button Click
    btnRefresh.addEventListener('click', () => {
        fetchReleaseNotes(true);
    });

    // Reset Filters Click
    btnResetFilters.addEventListener('click', () => {
        resetAllFilters();
    });

    // Search Input Change (Debounced input helper)
    let searchDebounceTimeout;
    searchInput.addEventListener('input', (e) => {
        currentSearchQuery = e.target.value.toLowerCase().trim();
        
        if (currentSearchQuery.length > 0) {
            clearSearchBtn.style.display = 'block';
        } else {
            clearSearchBtn.style.display = 'none';
        }
        
        clearTimeout(searchDebounceTimeout);
        searchDebounceTimeout = setTimeout(() => {
            applyFilters();
        }, 150);
    });

    // Clear Search Click
    clearSearchBtn.addEventListener('click', () => {
        searchInput.value = '';
        currentSearchQuery = '';
        clearSearchBtn.style.display = 'none';
        applyFilters();
        searchInput.focus();
    });

    // Filter Tabs Click
    typeFilters.addEventListener('click', (e) => {
        const clickedBtn = e.target.closest('.filter-tab');
        if (!clickedBtn) return;
        
        typeFilters.querySelectorAll('.filter-tab').forEach(btn => btn.classList.remove('active'));
        clickedBtn.classList.add('active');
        
        currentTypeFilter = clickedBtn.getAttribute('data-type');
        applyFilters();
    });

    // Sorting Dropdown Change
    sortSelect.addEventListener('change', (e) => {
        currentSortOrder = e.target.value;
        applyFilters();
    });

    // Modal Close
    modalCloseBtn.addEventListener('click', closeTweetComposer);
    
    // Close modal when clicking overlay background
    tweetModal.addEventListener('click', (e) => {
        if (e.target === tweetModal) closeTweetComposer();
    });

    // Keyboard support: Escape key closes modal
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && tweetModal.classList.contains('show')) {
            closeTweetComposer();
        }
    });

    // Textarea input listening
    tweetTextarea.addEventListener('input', updateCharCounter);

    // Tweet Send Click
    btnSubmitTweet.addEventListener('click', submitTweet);

    // ==========================================================================
    // UI Helpers
    // ==========================================================================

    function resetAllFilters() {
        searchInput.value = '';
        currentSearchQuery = '';
        clearSearchBtn.style.display = 'none';
        
        typeFilters.querySelectorAll('.filter-tab').forEach(btn => btn.classList.remove('active'));
        typeFilters.querySelector('[data-type="all"]').classList.add('active');
        currentTypeFilter = 'all';
        
        sortSelect.value = 'newest';
        currentSortOrder = 'newest';
        
        if (allItems.length === 0) {
            fetchReleaseNotes(true);
        } else {
            applyFilters();
        }
    }

    function updateStats() {
        statTotal.textContent = allItems.length;
        statFeatures.textContent = allItems.filter(i => i.type === 'feature').length;
        statIssues.textContent = allItems.filter(i => i.type === 'issue').length;
        statDeprecations.textContent = allItems.filter(i => i.type === 'deprecation').length;
    }

    function updateSyncTimeStatus(source) {
        statusDot.className = "status-dot green";
        
        if (!lastFetchedTimestamp) {
            statusText.textContent = "Synced";
            return;
        }
        
        const date = new Date(lastFetchedTimestamp * 1000);
        // Format time as HH:MM AM/PM
        let hours = date.getHours();
        let minutes = date.getMinutes();
        const ampm = hours >= 12 ? 'PM' : 'AM';
        hours = hours % 12;
        hours = hours ? hours : 12; // the hour '0' should be '12'
        minutes = minutes < 10 ? '0' + minutes : minutes;
        const timeStr = `${hours}:${minutes} ${ampm}`;
        
        statusText.textContent = `Synced at ${timeStr} (${source})`;
    }

    function showToast(message, type = 'success') {
        toastMessage.textContent = message;
        toast.className = `toast-notification show ${type}`;
        
        setTimeout(() => {
            toast.classList.remove('show');
        }, 3000);
    }
});
