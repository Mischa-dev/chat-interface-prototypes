<script lang="ts">
  const quotes = [['Every tool I love disappears when I use it.', 'juniper'], ['Make it work, make it right, make it fast.', 'kent beck'], ['Simplicity is prerequisite for reliability.', 'dijkstra'], ['The details are not the details. They make the design.', 'eames'], ['Plan the first and last day; improvise the middle.', 'opus']];
  let i = $state(new Date().getDate() % quotes.length);
</script>
<button type="button" class="qt" onclick={() => (i = (i + 1) % quotes.length)} aria-label="Next quote"><span>“{quotes[i][0]}”</span><small>— {quotes[i][1]}</small></button>
<style>
  .qt { height: 100%; width: 100%; display: flex; flex-direction: column; justify-content: center; gap: 6px; padding: 12px; text-align: left; }
  span { font-size: 15px; line-height: 1.45; color: var(--fg); font-style: italic; }
  small { font: 11px var(--mono); color: var(--fg-3); }
</style>
