import os
import chromadb
import sys
from pathlib import Path

# Add project root to path
sys.path.append(str(Path(__file__).parent.parent))

from rag.embed_content import get_collection
from dotenv import load_dotenv
load_dotenv()

print("🏁 Starting diagnostic query...")
try:
    coll = get_collection()
    print("✅ Collection loaded.")
    res = coll.query(query_texts=["hello world"], n_results=1)
    print("✅ Query successful!")
    print(res)
except Exception as e:
    print(f"❌ Query failed with error: {type(e).__name__}: {e}")
    import traceback
    traceback.print_exc()
