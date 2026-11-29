(function () {

  const USER_ID = "YOUR_USER_ID";  // Utilisateur Zotero (numérique, pas le nom d'utilisateur, voir Settings)
  const TAG = "YOUR_SOURCE_TAG";   // Tag source des citations
  const LIMIT = YOUR_LIMIT;        // Nombre maximum de citations à charger

  const rqBaseURL = `https://api.zotero.org/users/${USER_ID}`;

  const rqApiURL =
    rqBaseURL +
    `/items?itemType=note&tag=${TAG}&limit=${LIMIT}&format=json&v=3`;

  const rqRefreshInterval = 7000;

  let rqQuotes = [];
  let rqCurrentIndex = 0;
  let rqPreviousKey = null;
  let rqTimer = null;
  let rqIsAnimating = false;

  // Find the H3, including if WordPress inserts it later
  function rqInit() {

    const rqElement = document.querySelector("h3#citations");

    if (rqElement) {
      rqLoadQuotes(rqElement);
      return;
    }

    const rqObserver = new MutationObserver(() => {

      const rqTarget = document.querySelector("h3#citations");

      if (rqTarget) {
        rqObserver.disconnect();
        rqLoadQuotes(rqTarget);
      }

    });

    rqObserver.observe(document.body, {
      childList: true,
      subtree: true
    });
  }

  // Extract nonempty text blocks from a Zotero note
  function rqExtractNoteBlocks(rqNoteHTML) {

    const rqDocument = new DOMParser()
      .parseFromString(rqNoteHTML || "", "text/html");

    // First, look for actual paragraph elements
    let rqBlocks = Array.from(
      rqDocument.body.querySelectorAll("p")
    )
      .map(p => p.textContent.trim())
      .filter(Boolean);

    if (rqBlocks.length >= 2) {
      return rqBlocks;
    }

    // Otherwise, inspect direct block-level elements
    if (rqBlocks.length === 0) {

      const rqBlockElements = Array.from(
        rqDocument.body.children
      );

      rqBlocks = rqBlockElements
        .map(element => element.textContent.trim())
        .filter(Boolean);

    }

    if (rqBlocks.length >= 2) {
      return rqBlocks;
    }

    // Finally, handle text separated by line breaks
    if (rqBlocks.length === 0) {

      const rqHTML = rqDocument.body.innerHTML;

      rqBlocks = rqHTML
        .split(/<br\s*\/?>/i)
        .map(block => {

          const rqTemp = document.createElement("div");

          rqTemp.innerHTML = block;

          return rqTemp.textContent.trim();

        })
        .filter(Boolean);

    }

    // Fallback for notes without identifiable paragraph structure
    if (rqBlocks.length === 0) {

      const rqText = rqDocument.body.textContent.trim();

      if (rqText) {
        rqBlocks = [rqText];
      }

    }

    return rqBlocks;
  }

  // Shuffle quotations
  function rqShuffle() {

    for (let i = rqQuotes.length - 1; i > 0; i--) {

      const j = Math.floor(Math.random() * (i + 1));

      [rqQuotes[i], rqQuotes[j]] =
        [rqQuotes[j], rqQuotes[i]];
    }

    // Avoid repeating the previous cycle's last quote
    if (
      rqQuotes.length > 1 &&
      rqQuotes[0].key === rqPreviousKey
    ) {
      [rqQuotes[0], rqQuotes[1]] =
        [rqQuotes[1], rqQuotes[0]];
    }

    rqCurrentIndex = 0;
  }

  // Fetch notes and parent metadata
  async function rqLoadQuotes(rqElement) {

    try {

      const rqResponse = await fetch(rqApiURL);

      if (!rqResponse.ok) {
        throw new Error("Zotero API: " + rqResponse.status);
      }

      const rqNotes = await rqResponse.json();

      const rqResults = await Promise.all(

        rqNotes.map(async rqNote => {

          if (!rqNote.data.parentItem) return null;

          // Extract note content
          const rqNoteBlocks = rqExtractNoteBlocks(
            rqNote.data.note
          );

          if (!rqNoteBlocks.length) return null;

          // First block is the quotation
          const rqCitation = rqNoteBlocks[0];

          // Second block, when present, is the quoted person
          const rqQuotedPerson =
            rqNoteBlocks.length >= 2
              ? rqNoteBlocks[1]
              : "";

          const rqParentResponse = await fetch(
            `${rqBaseURL}/items/${rqNote.data.parentItem}?format=json`
          );

          if (!rqParentResponse.ok) return null;

          const rqParent = await rqParentResponse.json();
          const rqData = rqParent.data;

          // Author from parent item
          const rqParentAuthor = (rqData.creators || [])
            .filter(c => c.creatorType === "author")
            .map(c =>
              c.name ||
              [c.firstName, c.lastName]
                .filter(Boolean)
                .join(" ")
            )
            .filter(Boolean)
            .join("; ");

          // Prefer the quoted person when a second block exists
          const rqAuteur =
            rqQuotedPerson || rqParentAuthor;

          // Book title or publication
          const rqPublication = (
            rqData.itemType === "book"
              ? rqData.title
              : rqData.publicationTitle ||
                rqData.bookTitle ||
                rqData.websiteTitle
          ) || "";

          return {
            key: rqNote.key,
            citation: rqCitation,
            auteur: rqAuteur,
            publication: rqPublication,
            url: rqData.url || ""
          };

        })
      );

      rqQuotes = rqResults.filter(Boolean);

      if (!rqQuotes.length) {
        console.warn("Zotero: No quotations found.");
        return;
      }

      // Initial shuffle
      rqShuffle();

      // Initial quotation
      const rqFirstQuote = rqQuotes[rqCurrentIndex++];

      rqPreviousKey = rqFirstQuote.key;

      rqElement.replaceChildren(
        rqCreateSlide(rqFirstQuote)
      );

      // Clickable parent URL
      rqSetLink(rqElement, rqFirstQuote.url);

      // Start automatic rotation after initial display
      if (rqTimer) clearTimeout(rqTimer);

      rqTimer = setTimeout(
        () => rqShowQuote(rqElement),
        rqRefreshInterval
      );

    } catch (rqError) {

      console.error("Zotero citations error:", rqError);

    }
  }

  // Create a quotation layer
  function rqCreateSlide(rqSelected) {

    const rqSlide = document.createElement("span");

    rqSlide.className = "citation-slide";

    // Quotation
    const rqQuote = document.createElement("i");

    rqQuote.textContent =
      `«\u00A0${rqSelected.citation}\u00A0»`;

    rqSlide.appendChild(rqQuote);

    // Author and publication
    if (rqSelected.auteur || rqSelected.publication) {

      rqSlide.append(
        document.createElement("br"),
        document.createElement("br")
      );

      if (rqSelected.auteur) {

        rqSlide.appendChild(
          document.createTextNode("— " + rqSelected.auteur)
        );

      }

      if (rqSelected.publication) {

        if (rqSelected.auteur) {

          rqSlide.appendChild(
            document.createTextNode(", ")
          );

        } else {

          rqSlide.appendChild(
            document.createTextNode("— ")
          );

        }

        const rqPub = document.createElement("i");

        rqPub.textContent = rqSelected.publication;

        rqSlide.appendChild(rqPub);
      }
    }

    return rqSlide;
  }

  // Set parent URL on the H3
  function rqSetLink(rqElement, rqURL) {

    rqElement.style.cursor = rqURL ? "pointer" : "default";

    rqElement.onclick = rqURL
      ? () => window.open(
          rqURL,
          "_blank",
          "noopener,noreferrer"
        )
      : null;
  }

  // Display next quotation
  function rqShowQuote(rqElement) {

    if (!rqQuotes.length || rqIsAnimating) return;

    rqIsAnimating = true;

    // Start a new cycle if necessary
    if (rqCurrentIndex >= rqQuotes.length) {
      rqShuffle();
    }

    const rqSelected = rqQuotes[rqCurrentIndex++];

    rqPreviousKey = rqSelected.key;

    // Current outgoing layer
    const rqOutgoing = rqElement.querySelector(
      ".citation-slide"
    );

    if (!rqOutgoing) {
      rqIsAnimating = false;
      return;
    }

    // Create incoming layer
    const rqIncoming = rqCreateSlide(rqSelected);

    rqIncoming.classList.add("citation-in");

    // Add incoming layer
    rqElement.appendChild(rqIncoming);

    // Update parent link
    rqSetLink(rqElement, rqSelected.url);

    // Start outgoing animation
    rqOutgoing.classList.add("citation-out");

    // Remove outgoing layer when its animation finishes
    rqOutgoing.addEventListener("animationend", (rqEvent) => {

      if (rqEvent.target !== rqOutgoing) return;

      rqOutgoing.remove();

    }, { once: true });

    // Wait until incoming animation finishes
    // before starting the next visibility interval
    rqIncoming.addEventListener("animationend", (rqEvent) => {

      if (rqEvent.target !== rqIncoming) return;

      rqIsAnimating = false;

      // Keep quotation fully visible for 4 seconds
      rqTimer = setTimeout(
        () => rqShowQuote(rqElement),
        rqRefreshInterval
      );

    }, { once: true });

  }

  // Start when document is ready
  if (document.readyState === "loading") {

    document.addEventListener(
      "DOMContentLoaded",
      rqInit,
      { once: true }
    );

  } else {

    rqInit();

  }

})();
