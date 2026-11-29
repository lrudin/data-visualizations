# Who works next to AI? (interactive)

D3 v7 page comparing two countries' workforces by exposure to generative AI.

## Files

| File | What it does |
|---|---|
| `prep_data.py` | Reads the raw data and writes `data/app.json` (the only file the page loads) |
| `index.html` | Page structure and text |
| `style.css` | Layout and styling |
| `main.js` | All the D3 code: guess bar, dot chart, job search, scatter |

## Run it

1. Download the ILO exposure scores (one time) and put `POLAND_FINAL_6digit_scores.xlsx` in your raw data folder:
   https://github.com/pgmyrek/POLAND_2025_GenAI_scores_6digit_occupations
2. Build the data (point `--raw` at the folder with your CSVs):
   ```bash
   uv run --with pandas --with openpyxl prep_data.py --raw ../static-project/data/raw
   ```
3. Start a local server (opening `index.html` directly won't load the JSON):
   ```bash
   python3 -m http.server 8000
   ```
   Then open http://localhost:8000

## Where to change things

- Default countries, default exposure levels, dot count: the `state` object and constants at the top of `main.js`
- Colors: `COLORS` in `main.js` and the variables at the top of `style.css`
- Which countries are included: `MIN_YEAR` and `MIN_WORKERS` in `prep_data.py`
- Which OECD industry the guess uses: `oecd()` in `prep_data.py` (uses a "Total" industry if your file has one, otherwise Manufacturing)

## Known simplification

Exposure levels are assigned per occupation group (9 ISCO-08 major groups), with each of the ILO's
~2,500 occupations counted equally. The same mix is used for every country. Say this on the page.
