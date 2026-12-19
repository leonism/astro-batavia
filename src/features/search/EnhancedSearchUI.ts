import EnhancedSearchEngine, {
  type SearchResult,
  type SearchFilters,
} from '@/features/search/EnhancedSearchEngine';

/**
 * Interface representing category information for search suggestions.
 */
interface CategoryInfo {
  /** The name of the category. */
  name: string;
  /** The number of documents in this category. */
  count: number;
  /** The CSS class for the category's color styling. */
  color: string;
}

/**
 * Interface representing tag information for search suggestions.
 */
interface TagInfo {
  /** The name of the tag. */
  name: string;
  /** The number of documents associated with this tag. */
  count: number;
  /** The CSS class for the tag's color styling. */
  color: string;
}

/**
 * Interface representing author information for search suggestions.
 */
interface AuthorInfo {
  /** The name of the author. */
  name: string;
  /** The number of documents written by this author. */
  count: number;
}

/**
 * User Interface controller for the Enhanced Search feature.
 * Manages the search overlay, input handling, results display, and keyboard navigation.
 */
export class EnhancedSearchUI {
  /** The underlying search engine instance. */
  private searchEngine: EnhancedSearchEngine;
  /** Cache of all searchable documents. */
  private allDocuments: any[] = [];
  /** The current search query string. */
  private currentQuery: string = '';
  /** Active search filters. */
  private currentFilters: SearchFilters = {};
  /** Index of the currently focused result for keyboard navigation. */
  private keyboardFocusIndex: number = -1;
  /** Array of current search results. */
  private searchResults: SearchResult[] = [];
  /** Timer ID for search input debouncing. */
  private debounceTimer: number | null = null;

  // DOM Elements
  private searchOverlay!: HTMLElement;
  private searchInput!: HTMLInputElement;
  private searchResultsContainer!: HTMLElement;
  private searchResultsSection!: HTMLElement;
  private searchSuggestions!: HTMLElement;
  private noResultsSection!: HTMLElement;
  private resultsHeader!: HTMLElement;
  private resultsCount!: HTMLElement;
  private resultsFilters!: HTMLElement;
  private searchPerformance!: HTMLElement;
  private searchTime!: HTMLElement;

  /**
   * Creates an instance of EnhancedSearchUI.
   * Initializes the search engine, UI elements, event listeners, and loads the search index.
   */
  constructor() {
    this.searchEngine = new EnhancedSearchEngine();
    this.initializeElements();
    this.setupEventListeners();
    this.loadSearchIndex();
  }

  /**
   * Initializes references to DOM elements used by the search UI.
   * Logs an error if essential elements are missing.
   *
   * @private
   */
  private initializeElements(): void {
    this.searchOverlay = document.getElementById('search-overlay')!;
    this.searchInput = document.getElementById('search-input') as HTMLInputElement;
    this.searchResultsContainer = document.getElementById('search-results-container')!;
    this.searchResultsSection = document.getElementById('search-results-section')!;
    this.searchSuggestions = document.getElementById('search-suggestions')!;
    this.noResultsSection = document.getElementById('no-results-section')!;
    this.resultsHeader = document.getElementById('results-header')!;
    this.resultsCount = document.getElementById('results-count')!;
    this.resultsFilters = document.getElementById('results-filters')!;
    this.searchPerformance = document.getElementById('search-performance')!;
    this.searchTime = document.getElementById('search-time')!;

    if (!this.searchInput || !this.searchResultsContainer || !this.searchOverlay) {
      console.error('Required search overlay elements not found.');
      return;
    }
  }

  /**
   * Loads the search index from the API and initializes the search engine.
   *
   * @private
   * @returns {Promise<void>} A promise that resolves when the index is loaded and initialized.
   */
  private async loadSearchIndex(): Promise<void> {
    try {
      const response = await fetch('/api/search-index');
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }
      this.allDocuments = await response.json();
      this.searchEngine.indexDocuments(this.allDocuments);
      console.log(`Enhanced search engine initialized with ${this.allDocuments.length} documents.`);

      // Initialize suggestions
      this.initializeSuggestions();
    } catch (error) {
      console.error('Failed to load search index:', error);
    }
  }

  /**
   * Sets up event listeners for the search input, overlay controls, and keyboard shortcuts.
   *
   * @private
   */
  private setupEventListeners(): void {
    // Search input
    this.searchInput.addEventListener('input', () => this.handleSearchInput());
    this.searchInput.addEventListener('keydown', (e) => this.handleKeyboardNavigation(e));
    this.searchInput.addEventListener('focus', () => this.handleSearchFocus());

    // Overlay controls
    const openButton = document.getElementById('open-search-overlay');
    const closeButton = document.getElementById('close-search-overlay');

    openButton?.addEventListener('click', (e) => {
      e.preventDefault();
      this.openSearchOverlay();
    });
    closeButton?.addEventListener('click', () => this.closeSearchOverlay());

    // Global keyboard shortcuts
    document.addEventListener('keydown', (e) => this.handleGlobalKeyboard(e));

    // Click outside to close
    this.searchOverlay.addEventListener('click', (e) => this.handleOverlayClick(e));
  }

  /**
   * Handles input events on the search field.
   * Debounces the search execution to improve performance.
   *
   * @private
   */
  private handleSearchInput(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    this.debounceTimer = window.setTimeout(() => {
      const query = this.searchInput.value.trim();
      this.currentQuery = query;
      this.performSearch(query);
    }, 150); // 150ms debounce
  }

  /**
   * Executes a search query and updates the UI with the results.
   *
   * @private
   * @param {string} query - The search query string.
   */
  private performSearch(query: string): void {
    const startTime = performance.now();

    if (query.length === 0) {
      this.showSuggestions();
      return;
    }

    if (query.length < 2) {
      this.showSuggestions();
      return;
    }

    // Perform search
    const results = this.searchEngine.search(query, this.currentFilters, {
      maxResults: 50,
      enableHighlighting: true,
      fuzzyThreshold: 0.7,
    });

    const endTime = performance.now();
    const searchTime = Math.round(endTime - startTime);

    this.searchResults = results;
    this.displayResults(results, query, searchTime);
    this.keyboardFocusIndex = -1; // Reset keyboard focus
  }

  /**
   * Renders the search results in the UI.
   *
   * @private
   * @param {SearchResult[]} results - The list of search results to display.
   * @param {string} query - The search query string.
   * @param {number} searchTime - The time taken to execute the search in milliseconds.
   */
  private displayResults(results: SearchResult[], query: string, searchTime: number): void {
    // Update performance indicator
    this.searchTime.textContent = `${searchTime}ms`;
    this.searchPerformance.classList.remove('hidden');

    if (results.length === 0) {
      this.showNoResults(query);
      return;
    }

    // Show results section
    this.searchSuggestions.classList.add('hidden');
    this.noResultsSection.classList.add('hidden');
    this.searchResultsSection.classList.remove('hidden');

    // Update results count
    this.resultsCount.textContent = `${results.length} result${results.length === 1 ? '' : 's'} for "${query}"`;

    // Update filters
    this.updateFilters(results);

    // Display results
    this.searchResultsContainer.innerHTML = results
      .map((result, index) => this.createResultCard(result, index))
      .join('');

    // Add click handlers for results
    this.addResultClickHandlers();
  }

  /**
   * Generates the HTML string for a single result card.
   *
   * @private
   * @param {SearchResult} result - The search result object.
   * @param {number} index - The index of the result in the results list.
   * @returns {string} The HTML string representing the result card.
   */
  private createResultCard(result: SearchResult, index: number): string {
    const tags = result.tags
      .slice(0, 3)
      .map(
        (tag) =>
          `<span class="inline-flex items-center px-2 py-1 rounded-full text-xs font-medium bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200">${tag}</span>`,
      )
      .join('');

    return `
      <div class="search-result-item p-4 rounded-xl border border-gray-200 dark:border-gray-700 hover:border-primary-500 dark:hover:border-primary-400 hover:shadow-lg transition-all duration-300 cursor-pointer group" data-index="${index}" data-url="${result.url}">
        <div class="flex flex-col space-y-3">
          ${
            result.heroImage
              ? `
            <div class="w-full h-32 rounded-lg overflow-hidden border border-gray-100 dark:border-gray-800 bg-gray-50 dark:bg-gray-900 shadow-sm group-hover:scale-[1.01] transition-transform duration-300">
              <img src="${result.heroImage}" alt="${result.title}" class="w-full h-full object-cover" />
            </div>
          `
              : `
            <div class="w-full h-24 bg-linear-to-br from-primary-400 to-primary-600 rounded-lg flex items-center justify-center shadow-sm">
              <svg class="w-10 h-10 text-white opacity-80" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"></path>
              </svg>
            </div>
          `
          }

          <div class="flex-1 min-w-0 space-y-2">
            <h3 class="text-base font-bold text-gray-900 dark:text-gray-100 group-hover:text-primary-600 dark:group-hover:text-primary-400 transition-colors line-clamp-2">
              ${result.highlightedTitle || result.title}
            </h3>
            <p class="text-gray-600 dark:text-gray-400 text-xs leading-relaxed line-clamp-2">
              ${result.highlightedDescription || result.description}
            </p>

            <div class="flex flex-wrap items-center gap-2 pt-1 border-t border-gray-100 dark:border-gray-800 mt-2">
              <span class="inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-black uppercase bg-primary-50 dark:bg-primary-900/40 text-primary-600 dark:text-primary-400 border border-primary-100 dark:border-primary-800">
                ${result.lang}
              </span>
              <div class="flex gap-1">
                ${tags}
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  /**
   * Updates the category filters based on the current search results.
   *
   * @private
   * @param {SearchResult[]} results - The list of search results.
   */
  private updateFilters(results: SearchResult[]): void {
    const categories = new Map<string, number>();

    results.forEach((result) => {
      if (result.category) {
        categories.set(result.category, (categories.get(result.category) || 0) + 1);
      }
    });

    const filterButtons = Array.from(categories.entries())
      .map(
        ([category, count]) =>
          `<button class="filter-btn px-3 py-1 text-sm rounded-full border border-gray-300 dark:border-gray-600 hover:border-primary-500 dark:hover:border-primary-400 transition-colors" data-filter="category" data-value="${category}">
        ${category} (${count})
      </button>`,
      )
      .join('');

    this.resultsFilters.innerHTML = filterButtons;

    // Add filter click handlers
    this.resultsFilters.querySelectorAll('.filter-btn').forEach((btn) => {
      btn.addEventListener('click', (e) => this.handleFilterClick(e));
    });
  }

  /**
   * Handles click events on filter buttons.
   * Toggles the selected filter and re-executes the search.
   *
   * @private
   * @param {Event} e - The click event.
   */
  private handleFilterClick(e: Event): void {
    const button = e.target as HTMLButtonElement;
    const filterType = button.dataset.filter;
    const filterValue = button.dataset.value;

    if (filterType === 'category' && filterValue) {
      this.currentFilters.category =
        this.currentFilters.category === filterValue ? undefined : filterValue;
      this.performSearch(this.currentQuery);
    }
  }

  /**
   * Adds click event listeners to search result items for analytics and navigation.
   *
   * @private
   */
  private addResultClickHandlers(): void {
    this.searchResultsContainer.querySelectorAll('.search-result-item').forEach((item, index) => {
      item.addEventListener('click', () => {
        const url = item.getAttribute('data-url');
        if (url) {
          // Track click for analytics
          this.searchEngine.trackResultClick(this.currentQuery, this.searchResults[index].id);
          window.location.href = url;
        }
      });
    });
  }

  /**
   * Displays the no results view and shows fallback suggestions.
   *
   * @private
   * @param {string} query - The search query that yielded no results.
   */
  private showNoResults(query: string): void {
    this.searchSuggestions.classList.add('hidden');
    this.searchResultsSection.classList.add('hidden');
    this.noResultsSection.classList.remove('hidden');

    // Show fallback suggestions
    const suggestions = this.searchEngine.getSuggestions(query, 5);
    const fallbackContainer = document.getElementById('search-suggestions-fallback')!;

    fallbackContainer.innerHTML = suggestions
      .map(
        (suggestion) =>
          `<button class="px-3 py-1 text-sm bg-gray-100 dark:bg-gray-700 rounded-full hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors" onclick="document.getElementById('search-input').value='${suggestion.text}'; document.getElementById('search-input').dispatchEvent(new Event('input'));">
        ${suggestion.text}
      </button>`,
      )
      .join('');
  }

  /**
   * Displays the default search suggestions view.
   * Hides the results and no results sections.
   *
   * @private
   */
  private showSuggestions(): void {
    this.searchResultsSection.classList.add('hidden');
    this.noResultsSection.classList.add('hidden');
    this.searchSuggestions.classList.remove('hidden');
    this.searchPerformance.classList.add('hidden');
  }

  /**
   * Initializes and renders the various suggestion lists (categories, tags, authors, popular searches).
   *
   * @private
   */
  private initializeSuggestions(): void {
    const categories = this.extractCategories();
    const tags = this.extractTags();
    const authors = this.extractAuthors();
    const popularSearches = this.searchEngine.getPopularSearches(5);

    // Populate categories
    const categoriesContainer = document.getElementById('categories-list')!;
    categoriesContainer.innerHTML = categories
      .map(
        (cat) =>
          `<button class="suggestion-item px-3 py-1 text-sm rounded-full transition-colors ${cat.color}" onclick="document.getElementById('search-input').value='category:${cat.name}'; document.getElementById('search-input').dispatchEvent(new Event('input'));">
        ${cat.name} (${cat.count})
      </button>`,
      )
      .join('');

    // Populate tags
    const tagsContainer = document.getElementById('tags-list')!;
    tagsContainer.innerHTML = tags
      .slice(0, 10)
      .map(
        (tag) =>
          `<button class="suggestion-item px-3 py-1 text-sm rounded-full transition-colors ${tag.color}" onclick="document.getElementById('search-input').value='${tag.name}'; document.getElementById('search-input').dispatchEvent(new Event('input'));">
        # ${tag.name}
      </button>`,
      )
      .join('');

    // Populate authors
    const authorsContainer = document.getElementById('authors-list')!;
    authorsContainer.innerHTML = authors
      .map(
        (author) =>
          `<button class="suggestion-item px-3 py-1 text-sm bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200 rounded-full hover:bg-purple-200 dark:hover:bg-purple-800 transition-colors" onclick="document.getElementById('search-input').value='author:${author.name}'; document.getElementById('search-input').dispatchEvent(new Event('input'));">
        ${author.name}
      </button>`,
      )
      .join('');

    // Populate popular searches
    const popularContainer = document.getElementById('popular-searches-list')!;
    popularContainer.innerHTML = popularSearches
      .map(
        (search) =>
          `<button class="suggestion-item flex items-center px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors w-full text-left" onclick="document.getElementById('search-input').value='${search.query}'; document.getElementById('search-input').dispatchEvent(new Event('input'));">
        <svg class="w-4 h-4 mr-2 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"></path>
        </svg>
        ${search.query}
        <span class="ml-auto text-xs text-gray-400">${search.count}</span>
      </button>`,
      )
      .join('');
  }

  /**
   * Extracts category information from the indexed documents.
   *
   * @private
   * @returns {CategoryInfo[]} An array of category information objects.
   */
  private extractCategories(): CategoryInfo[] {
    const categoryMap = new Map<string, number>();
    this.allDocuments.forEach((doc) => {
      if (doc.category) {
        categoryMap.set(doc.category, (categoryMap.get(doc.category) || 0) + 1);
      }
    });

    const colors = [
      'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200 hover:bg-blue-200 dark:hover:bg-blue-800',
      'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200 hover:bg-green-200 dark:hover:bg-green-800',
      'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200 hover:bg-yellow-200 dark:hover:bg-yellow-800',
      'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200 hover:bg-red-200 dark:hover:bg-red-800',
      'bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-200 hover:bg-purple-200 dark:hover:bg-purple-800',
    ];

    return Array.from(categoryMap.entries()).map(([name, count], index) => ({
      name,
      count,
      color: colors[index % colors.length],
    }));
  }

  /**
   * Extracts tag information from the indexed documents.
   *
   * @private
   * @returns {TagInfo[]} An array of tag information objects, sorted by count.
   */
  private extractTags(): TagInfo[] {
    const tagMap = new Map<string, number>();
    this.allDocuments.forEach((doc) => {
      if (doc.tags) {
        doc.tags.forEach((tag: string) => {
          tagMap.set(tag, (tagMap.get(tag) || 0) + 1);
        });
      }
    });

    const colors = [
      'bg-indigo-100 text-indigo-800 dark:bg-indigo-900 dark:text-indigo-200 hover:bg-indigo-200 dark:hover:bg-indigo-800',
      'bg-pink-100 text-pink-800 dark:bg-pink-900 dark:text-pink-200 hover:bg-pink-200 dark:hover:bg-pink-800',
      'bg-teal-100 text-teal-800 dark:bg-teal-900 dark:text-teal-200 hover:bg-teal-200 dark:hover:bg-teal-800',
      'bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-200 hover:bg-orange-200 dark:hover:bg-orange-800',
    ];

    return Array.from(tagMap.entries())
      .sort(([, a], [, b]) => b - a)
      .map(([name, count], index) => ({
        name,
        count,
        color: colors[index % colors.length],
      }));
  }

  /**
   * Extracts author information from the indexed documents.
   *
   * @private
   * @returns {AuthorInfo[]} An array of author information objects.
   */
  private extractAuthors(): AuthorInfo[] {
    const authorMap = new Map<string, number>();
    this.allDocuments.forEach((doc) => {
      if (doc.author) {
        authorMap.set(doc.author, (authorMap.get(doc.author) || 0) + 1);
      }
    });

    return Array.from(authorMap.entries()).map(([name, count]) => ({
      name,
      count,
    }));
  }

  /**
   * Handles keyboard navigation events within the search results.
   * Supports ArrowDown, ArrowUp, Enter, and Escape keys.
   *
   * @private
   * @param {KeyboardEvent} e - The keyboard event.
   */
  private handleKeyboardNavigation(e: KeyboardEvent): void {
    const visibleResults = this.searchResultsContainer.querySelectorAll('.search-result-item');

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        this.keyboardFocusIndex = Math.min(this.keyboardFocusIndex + 1, visibleResults.length - 1);
        this.updateKeyboardFocus(visibleResults);
        break;
      case 'ArrowUp':
        e.preventDefault();
        this.keyboardFocusIndex = Math.max(this.keyboardFocusIndex - 1, -1);
        this.updateKeyboardFocus(visibleResults);
        break;
      case 'Enter':
        if (this.keyboardFocusIndex >= 0 && this.keyboardFocusIndex < visibleResults.length) {
          e.preventDefault();
          (visibleResults[this.keyboardFocusIndex] as HTMLElement).click();
        }
        break;
      case 'Escape':
        this.closeSearchOverlay();
        break;
    }
  }

  /**
   * Updates the visual focus state of result items during keyboard navigation.
   *
   * @private
   * @param {NodeListOf<Element>} results - The list of result elements.
   */
  private updateKeyboardFocus(results: NodeListOf<Element>): void {
    results.forEach((result, index) => {
      if (index === this.keyboardFocusIndex) {
        result.classList.add('keyboard-focused');
        result.scrollIntoView({ block: 'nearest' });
      } else {
        result.classList.remove('keyboard-focused');
      }
    });
  }

  /**
   * Handles global keyboard shortcuts (e.g., Ctrl+K to open search).
   *
   * @private
   * @param {KeyboardEvent} e - The keyboard event.
   */
  private handleGlobalKeyboard(e: KeyboardEvent): void {
    // Ctrl+K or Cmd+K to open search
    if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
      e.preventDefault();
      this.openSearchOverlay();
    }
  }

  /**
   * Handles focus events on the search input.
   * Shows suggestions if the query is empty.
   *
   * @private
   */
  private handleSearchFocus(): void {
    if (this.currentQuery.length === 0) {
      this.showSuggestions();
    }
  }

  /**
   * Handles click events on the search overlay.
   * Closes the overlay if the click is outside the content area.
   *
   * @private
   * @param {Event} e - The click event.
   */
  private handleOverlayClick(e: Event): void {
    const contentArea = this.searchOverlay.querySelector('.max-w-4xl');
    if (contentArea && !contentArea.contains(e.target as Node)) {
      this.closeSearchOverlay();
    }
  }

  /**
   * Opens the search overlay and focuses the search input.
   * Disables body scrolling.
   */
  public openSearchOverlay(): void {
    this.searchOverlay.classList.remove('hidden');
    this.searchOverlay.setAttribute('aria-hidden', 'false');
    this.searchInput.focus();
    document.body.style.overflow = 'hidden';

    if (this.currentQuery.length === 0) {
      this.showSuggestions();
    }
  }

  /**
   * Closes the search overlay and resets the search state.
   * Restores body scrolling.
   */
  public closeSearchOverlay(): void {
    this.searchOverlay.classList.add('hidden');
    this.searchOverlay.setAttribute('aria-hidden', 'true');
    this.searchInput.value = '';
    this.currentQuery = '';
    this.keyboardFocusIndex = -1;
    document.body.style.overflow = '';

    // Clear results and show suggestions
    this.showSuggestions();
    this.searchResultsContainer.innerHTML = '';
  }
}
