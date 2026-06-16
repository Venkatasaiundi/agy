import time
import urllib.request
import xml.etree.ElementTree as ET
from flask import Flask, jsonify, render_template, request

app = Flask(__name__)

FEED_URL = "https://docs.cloud.google.com/feeds/bigquery-release-notes.xml"
NAMESPACE = {"atom": "http://www.w3.org/2005/Atom"}

# In-memory cache for release notes
feed_cache = {
    "data": None,
    "last_fetched": 0
}
CACHE_DURATION = 300  # 5 minutes in seconds

def fetch_and_parse_feed():
    """Fetches the RSS feed and parses it into structured entry details."""
    req = urllib.request.Request(
        FEED_URL, 
        headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)"}
    )
    with urllib.request.urlopen(req, timeout=15) as response:
        xml_data = response.read()
    
    root = ET.fromstring(xml_data)
    entries = []
    
    for entry_el in root.findall("atom:entry", NAMESPACE):
        title_el = entry_el.find("atom:title", NAMESPACE)
        id_el = entry_el.find("atom:id", NAMESPACE)
        updated_el = entry_el.find("atom:updated", NAMESPACE)
        link_el = entry_el.find("atom:link", NAMESPACE)
        content_el = entry_el.find("atom:content", NAMESPACE)
        
        # Extract content text and attributes
        title = title_el.text.strip() if title_el is not None and title_el.text else ""
        entry_id = id_el.text.strip() if id_el is not None and id_el.text else ""
        updated = updated_el.text.strip() if updated_el is not None and updated_el.text else ""
        
        # Find alternate link href
        link = ""
        if link_el is not None:
            link = link_el.attrib.get("href", "")
        
        content = content_el.text.strip() if content_el is not None and content_el.text else ""
        
        entries.append({
            "title": title,
            "id": entry_id,
            "updated": updated,
            "link": link,
            "content": content
        })
        
    return entries

@app.route("/")
def index():
    """Renders the main client page."""
    return render_template("index.html")

@app.route("/api/release-notes")
def get_release_notes():
    """API endpoint to get the release notes (cached or live)."""
    force_refresh = request.args.get("refresh", "false").lower() == "true"
    now = time.time()
    
    # Determine whether we need to fetch from network
    needs_fetch = (
        force_refresh or 
        not feed_cache["data"] or 
        (now - feed_cache["last_fetched"] > CACHE_DURATION)
    )
    
    if needs_fetch:
        try:
            feed_cache["data"] = fetch_and_parse_feed()
            feed_cache["last_fetched"] = now
            return jsonify({
                "status": "success",
                "source": "network",
                "last_fetched": feed_cache["last_fetched"],
                "data": feed_cache["data"]
            })
        except Exception as e:
            # Fallback to cache if request fails but cache exists
            if feed_cache["data"]:
                return jsonify({
                    "status": "warning",
                    "message": f"Failed to refresh feed: {str(e)}. Displaying cached data.",
                    "source": "cache",
                    "last_fetched": feed_cache["last_fetched"],
                    "data": feed_cache["data"]
                })
            return jsonify({
                "status": "error",
                "message": f"Failed to fetch feed: {str(e)}"
            }), 500
            
    return jsonify({
        "status": "success",
        "source": "cache",
        "last_fetched": feed_cache["last_fetched"],
        "data": feed_cache["data"]
    })

if __name__ == "__main__":
    app.run(debug=True, host="127.0.0.1", port=5000)
