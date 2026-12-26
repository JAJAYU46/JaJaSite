---
{
  "title": "Industrial Standards AI Agent",
  "description": "Prototyped an industrial-standards question-answering tool using vectorized reference documents and retrieval-augmented generation, with a user-facing interface.",
  "date": "2026-11-08",
  "dateVerified": false,
  "author": "jaja",
  "projectCategory": "software",
  "tags": [
    "software"
  ],
  "technologies": [
    "RAG",
    "Vector Database",
    "AI Agent",
    "Gradio"
  ],
  "order": 100,
  "featured": false,
  "showOnHome": false,
  "cover": "uploads/99c26fca-372b-4b67-bc1a-667160947219.jpg",
  "coverAlt": "Source project image for Industrial Standards AI Agent",
  "resources": [
    {
      "label": "Prototype Documentation",
      "url": "https://drive.google.com/file/d/1UCBANRYIlkimmNB1PdLxv-PzzwGbCck9/view?usp=drive_link"
    },
    {
      "label": "Original Project Image (Google Drive)",
      "url": "https://drive.google.com/thumbnail?id=1a1MB7NaofM5HRwrkvasniyOb-Rmgqg_3"
    },
    {
      "label": "Prototype Demonstration (linked in the report)",
      "url": "https://youtu.be/UfZgKLt_768?si=UbmXFmzrK2Mg4VCF"
    },
    {
      "label": "Gather Town Exhibition Presentation (linked in the report)",
      "url": "https://youtu.be/ALsJD0Rnkuc?si=W2TTRqhqdLSPz6jS"
    },
    {
      "label": "Project Files (linked in the report)",
      "url": "https://drive.google.com/drive/folders/1mVwZOQpd_-JzKka9I75hcWHPUD8VF2XR?usp=drive_link"
    },
    {
      "label": "Colab Notebook (linked in the report)",
      "url": "https://colab.research.google.com/drive/16uX9aaFbItnxTt6MBq_Pn42K9p5DX78u?usp=drive_link"
    },
    {
      "label": "Original Project Proposal (linked in the report)",
      "url": "https://drive.google.com/file/d/10f8SDH_P3T2t06zu7ll3zg6KXD_RvlSs/view?usp=drive_link"
    }
  ],
  "youtubeUrl": "https://youtu.be/UfZgKLt_768?si=UbmXFmzrK2Mg4VCF",
  "youtubeLabel": "Prototype demonstration",
  "editorSections": [
    {
      "id": "legacy-1bb2b647f5-section-0",
      "title": "Overview",
      "visible": true,
      "blocks": [
        {
          "id": "legacy-1bb2b647f5-block-0",
          "type": "paragraph",
          "text": "This prototype answers questions about industrial standards using reference knowledge and user-supplied standards documents. It is a project implementation of retrieval-augmented generation (RAG).",
          "level": 3,
          "items": [],
          "ordered": false,
          "src": "",
          "alt": "",
          "caption": "",
          "url": "",
          "images": [],
          "layout": "full",
          "ratio": "50/50",
          "align": "center",
          "size": "large",
          "aspect": "natural",
          "language": "text",
          "focalX": 50,
          "focalY": 50
        }
      ]
    },
    {
      "id": "legacy-1bb2b647f5-section-1",
      "title": "Implementation",
      "visible": true,
      "blocks": [
        {
          "id": "legacy-1bb2b647f5-block-1",
          "type": "paragraph",
          "text": "Reference files and uploaded standards documents are converted into a vector database. A Gradio interface accepts documents and questions, and retrieved material is passed to an answering agent.\n\nThe public project report identifies `sentence-transformers/all-MiniLM-L6-v2` for embeddings and `llama-3.3-70b-versatile` for the agent. Its workflow includes a table-processing stage that reorganizes extracted data into JSON, followed by retrieval of relevant passages and a separate answering stage.\n\nThis is a prototype workflow, not a validated standards-compliance decision system. No answer-accuracy, reliability, or advanced AI research claims are made.",
          "level": 3,
          "items": [],
          "ordered": false,
          "src": "",
          "alt": "",
          "caption": "",
          "url": "",
          "images": [],
          "layout": "full",
          "ratio": "50/50",
          "align": "center",
          "size": "large",
          "aspect": "natural",
          "language": "text",
          "focalX": 50,
          "focalY": 50
        }
      ]
    },
    {
      "id": "legacy-1bb2b647f5-section-2",
      "title": "Technologies",
      "visible": true,
      "blocks": [
        {
          "id": "legacy-1bb2b647f5-block-2",
          "type": "paragraph",
          "text": "Vector databases, retrieval-augmented generation, an AI agent workflow, and Gradio. The report supplies a demonstration, an exhibition presentation, a notebook, project files, and the proposal; their original URLs are preserved in Resources.",
          "level": 3,
          "items": [],
          "ordered": false,
          "src": "",
          "alt": "",
          "caption": "",
          "url": "",
          "images": [],
          "layout": "full",
          "ratio": "50/50",
          "align": "center",
          "size": "large",
          "aspect": "natural",
          "language": "text",
          "focalX": 50,
          "focalY": 50
        }
      ]
    }
  ],
  "coverPosition": "center",
  "draft": false
}
---

## Overview

This prototype answers questions about industrial standards using reference knowledge and user-supplied standards documents. It is a project implementation of retrieval-augmented generation (RAG).

## Implementation

Reference files and uploaded standards documents are converted into a vector database. A Gradio interface accepts documents and questions, and retrieved material is passed to an answering agent.

The public project report identifies `sentence-transformers/all-MiniLM-L6-v2` for embeddings and `llama-3.3-70b-versatile` for the agent. Its workflow includes a table-processing stage that reorganizes extracted data into JSON, followed by retrieval of relevant passages and a separate answering stage.

This is a prototype workflow, not a validated standards-compliance decision system. No answer-accuracy, reliability, or advanced AI research claims are made.

## Technologies

Vector databases, retrieval-augmented generation, an AI agent workflow, and Gradio. The report supplies a demonstration, an exhibition presentation, a notebook, project files, and the proposal; their original URLs are preserved in Resources.
