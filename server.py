# server.py
# Merged server: mood detection (OpenCV) + signup/login + student results + students list
from datetime import datetime
from flask import Flask, request, jsonify, send_from_directory
from flask_sqlalchemy import SQLAlchemy
from flask_cors import CORS
import bcrypt
import os
import base64
import numpy as np
import cv2
import json

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

app = Flask(__name__, static_folder='.', static_url_path='/')
CORS(app)  # restrict origins in production

# DB config (SQLite for dev)
app.config['SQLALCHEMY_DATABASE_URI'] = 'sqlite:///' + os.path.join(BASE_DIR, 'eduquest_app.db')
app.config['SQLALCHEMY_TRACK_MODIFICATIONS'] = False
db = SQLAlchemy(app)

# -----------------------
# Models
# -----------------------
class Signup(db.Model):
    __tablename__ = 'signup'
    id = db.Column(db.Integer, primary_key=True)
    first_name = db.Column(db.String(120), nullable=False)
    last_name = db.Column(db.String(120), nullable=False)
    parent_email = db.Column(db.String(200), nullable=False)
    student_email = db.Column(db.String(200), nullable=True)
    phone = db.Column(db.String(50), nullable=False)
    grade_group = db.Column(db.String(50), nullable=False)
    signup_date = db.Column(db.DateTime, default=datetime.utcnow)
    iq_score = db.Column(db.Float, nullable=True)
    eq_score = db.Column(db.Float, nullable=True)
    learning_pace = db.Column(db.String(50), nullable=True)
    mood_data = db.Column(db.Text, nullable=True)  # JSON string

class Login(db.Model):
    __tablename__ = 'login'
    id = db.Column(db.Integer, primary_key=True)
    email = db.Column(db.String(200), unique=True, nullable=False)
    password_hash = db.Column(db.String(200), nullable=False)
    user_type = db.Column(db.String(50), nullable=False, default='student')
    created_at = db.Column(db.DateTime, default=datetime.utcnow)
    last_login = db.Column(db.DateTime, nullable=True)

class SigninLog(db.Model):
    __tablename__ = 'signin_logs'
    id = db.Column(db.Integer, primary_key=True)
    login_id = db.Column(db.Integer, nullable=True)
    email = db.Column(db.String(200), nullable=True)
    success = db.Column(db.Boolean, default=False)
    ip_address = db.Column(db.String(100), nullable=True)
    user_agent = db.Column(db.String(300), nullable=True)
    timestamp = db.Column(db.DateTime, default=datetime.utcnow)

# -----------------------
# OpenCV cascades for lightweight mood/attention heuristics
# -----------------------
face_cascade = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_frontalface_default.xml')
smile_cascade = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_smile.xml')
eye_cascade = cv2.CascadeClassifier(cv2.data.haarcascades + 'haarcascade_eye.xml')

def decode_base64_image(data_base64):
    try:
        img_data = base64.b64decode(data_base64)
        arr = np.frombuffer(img_data, np.uint8)
        img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        return img
    except Exception as e:
        print("decode error:", e)
        return None

# -----------------------
# DB init utility (runs inside app context)
# -----------------------
def init_db():
    with app.app_context():
        db.create_all()
        # create demo teacher account if not exists
        if not Login.query.filter_by(email='teacher@eduquest.com').first():
            pw = 'teacher123'
            ph = bcrypt.hashpw(pw.encode('utf-8'), bcrypt.gensalt()).decode('utf-8')
            t = Login(email='teacher@eduquest.com', password_hash=ph, user_type='teacher')
            db.session.add(t)
            db.session.commit()
    print("DB initialized.")

# -----------------------
# API: Mood analyze
# -----------------------
@app.route('/api/mood_analyze', methods=['POST'])
def mood_analyze():
    data = request.get_json(silent=True)
    if not data or 'image_base64' not in data:
        return jsonify({"error": "no image provided"}), 400

    img = decode_base64_image(data['image_base64'])
    if img is None:
        return jsonify({"error": "could not decode image"}), 400

    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    faces = face_cascade.detectMultiScale(gray, scaleFactor=1.1, minNeighbors=5, minSize=(80, 80))
    if len(faces) == 0:
        return jsonify({"mood": "NoFace", "attention": False, "confidence": 0.0})

    x, y, w, h = faces[0]
    face_roi_gray = gray[y:y+h, x:x+w]

    smiles = smile_cascade.detectMultiScale(face_roi_gray, scaleFactor=1.7, minNeighbors=20)
    eyes = eye_cascade.detectMultiScale(face_roi_gray, scaleFactor=1.1, minNeighbors=5)

    mood = "Neutral"
    attention = True
    confidence = 0.5

    if len(smiles) > 0:
        mood = "Happy"
        confidence = min(0.95, 0.6 + min(len(smiles), 3) * 0.1)
    elif len(eyes) == 0:
        mood = "Sad"
        confidence = 0.45
        attention = False
    else:
        mood = "Neutral"
        confidence = 0.6

    return jsonify({"mood": mood, "attention": bool(attention), "confidence": float(confidence)})

# -----------------------
# API: Signup / Login / Students / Save results
# -----------------------
@app.route('/api/signup', methods=['POST'])
def api_signup():
    data = request.get_json(silent=True) or {}
    required = ['first_name', 'last_name', 'parent_email', 'phone', 'grade_group', 'password']
    for r in required:
        if not data.get(r):
            return jsonify({'error': f'{r} is required'}), 400

    parent_email = data['parent_email'].strip().lower()
    if Login.query.filter_by(email=parent_email).first():
        return jsonify({'error': 'Email already registered'}), 400

    signup = Signup(
        first_name=data['first_name'].strip(),
        last_name=data['last_name'].strip(),
        parent_email=parent_email,
        student_email=(data.get('student_email') or None),
        phone=data['phone'].strip(),
        grade_group=data['grade_group'].strip()
    )
    db.session.add(signup)
    db.session.commit()

    pw = data['password']
    pw_hash = bcrypt.hashpw(pw.encode('utf-8'), bcrypt.gensalt()).decode('utf-8')
    login = Login(email=parent_email, password_hash=pw_hash, user_type='student')
    db.session.add(login)
    db.session.commit()

    return jsonify({'status': 'ok', 'signup_id': signup.id}), 201

@app.route('/api/login', methods=['POST'])
def api_login():
    """
    Improved error handling and logging for login endpoint.
    """
    data = request.get_json(silent=True) or {}
    email = (data.get('email') or '').strip().lower()
    password = data.get('password') or ''
    if not email or not password:
        return jsonify({'error': 'email and password required'}), 400

    try:
        login = Login.query.filter_by(email=email).first()
        ip = request.remote_addr
        ua = request.headers.get('User-Agent')

        if not login:
            # log failure
            with app.app_context():
                log = SigninLog(login_id=None, email=email, success=False, ip_address=ip, user_agent=ua)
                db.session.add(log)
                db.session.commit()
            return jsonify({'error': 'invalid credentials'}), 401

        # verify password
        try:
            password_matches = bcrypt.checkpw(password.encode('utf-8'), login.password_hash.encode('utf-8'))
        except Exception as pw_e:
            # if password verification itself fails, log and return clear message
            print(f"[LOGIN] password check exception for {email}: {pw_e}")
            return jsonify({'error': 'internal password verification error'}), 500

        if password_matches:
            # success path
            with app.app_context():
                login.last_login = datetime.utcnow()
                db.session.commit()

                signup = Signup.query.filter((Signup.parent_email == email) | (Signup.student_email == email)).first()

                log = SigninLog(login_id=login.id, email=email, success=True, ip_address=ip, user_agent=ua)
                db.session.add(log)
                db.session.commit()

            profile = {}
            if signup:
                profile = {
                    'id': signup.id,
                    'first_name': signup.first_name,
                    'last_name': signup.last_name,
                    'parent_email': signup.parent_email,
                    'student_email': signup.student_email,
                    'phone': signup.phone,
                    'grade_group': signup.grade_group
                }
            else:
                profile = {'id': None, 'parent_email': email}

            return jsonify({'status': 'ok', 'profile': profile, 'user_type': login.user_type}), 200
        else:
            # wrong password
            with app.app_context():
                log = SigninLog(login_id=login.id, email=email, success=False, ip_address=ip, user_agent=ua)
                db.session.add(log)
                db.session.commit()
            return jsonify({'error': 'invalid credentials'}), 401

    except Exception as e:
        # Log full stack trace to server console so you can see it in terminal
        import traceback, sys
        traceback.print_exc(file=sys.stderr)
        # Return a helpful message (do not leak sensitive internals)
        return jsonify({'error': 'server error', 'detail': str(e)}), 500


@app.route('/api/students', methods=['GET'])
def api_get_students():
    students = Signup.query.order_by(Signup.signup_date.desc()).all()
    data = []
    for s in students:
        mood_data_parsed = None
        try:
            mood_data_parsed = json.loads(s.mood_data) if s.mood_data else None
        except:
            mood_data_parsed = None
        data.append({
            'id': s.id,
            'first_name': s.first_name,
            'last_name': s.last_name,
            'parent_email': s.parent_email,
            'student_email': s.student_email,
            'phone': s.phone,
            'grade_group': s.grade_group,
            'signup_date': s.signup_date.isoformat() if s.signup_date else None,
            'iq_score': s.iq_score,
            'eq_score': s.eq_score,
            'learning_pace': s.learning_pace,
            'mood_data': mood_data_parsed
        })
    return jsonify({'students': data})

@app.route('/api/student_result', methods=['POST'])
def api_student_result():
    data = request.get_json(silent=True) or {}
    parent_email = (data.get('parent_email') or '').strip().lower()
    if not parent_email:
        return jsonify({'error': 'parent_email required'}), 400

    signup = Signup.query.filter_by(parent_email=parent_email).first()
    if not signup:
        return jsonify({'error': 'no signup found for this email'}), 404

    if 'iq_score' in data:
        try:
            signup.iq_score = float(data['iq_score'])
        except:
            pass
    if 'eq_score' in data:
        try:
            signup.eq_score = float(data['eq_score'])
        except:
            pass
    if 'learning_pace' in data:
        signup.learning_pace = data['learning_pace']
    if 'mood_data' in data:
        try:
            signup.mood_data = json.dumps(data['mood_data'])
        except:
            signup.mood_data = None

    db.session.commit()
    return jsonify({'status': 'ok'})

# Serve index.html
@app.route('/')
def index():
    return send_from_directory('.', 'index.html')

# Run
if __name__ == '__main__':
    if not os.path.exists(os.path.join(BASE_DIR, 'eduquest_app.db')):
        init_db()
    app.run(host='0.0.0.0', port=5000, debug=True)
