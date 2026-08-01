import os

from flask import Flask, jsonify, render_template, request

from parser import ScheduleParseError, parse_pdf_bytes

app = Flask(__name__)
app.config['MAX_CONTENT_LENGTH'] = 25 * 1024 * 1024  # 25 MB


@app.route('/')
def index():
    return render_template('index.html')


@app.route('/api/parse', methods=['POST'])
def api_parse():
    upload = request.files.get('file')
    if upload is None or upload.filename == '':
        return jsonify({'error': 'No file was uploaded.'}), 400
    if not upload.filename.lower().endswith('.pdf'):
        return jsonify({'error': 'Please upload a PDF file.'}), 400

    pdf_bytes = upload.read()
    try:
        result = parse_pdf_bytes(pdf_bytes)
    except ScheduleParseError as e:
        return jsonify({'error': str(e)}), 422

    return jsonify(result)


if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    app.run(host='0.0.0.0', port=port, debug=True)
