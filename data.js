/* CareWell Clinic demo content.
   TODO: Supabase — replace this file with tables (clinic_settings, doctors,
   services, faqs, testimonials) and load them in app.js. */

const CareWellData = {
  clinic: {
    name: "CareWell Clinic",
    shortName: "CareWell",
    city: "Camp, Pune",
    address: "214, MG Road, Camp, Pune 411001",
    phone: "9876543210",
    phoneDisplay: "+91 98765 43210",
    whatsapp: "9876543210",
    email: "care@carewellclinic.in",
    mapsUrl: "https://www.google.com/maps/search/?api=1&query=214+MG+Road+Camp+Pune",
    branches: [
      { city: "Pune", label: "Camp, Pune (Main)", address: "214, MG Road, Camp, Pune 411001" },
      { city: "Bhiwadi", label: "Bhiwadi Branch", address: "Sector 3, Alwar Bypass Road, Bhiwadi 301019" },
      { city: "Jaipur", label: "Jaipur Branch", address: "C-Scheme, Ashok Marg, Jaipur 302001" }
    ],
    closedWeekdays: [0],
    slots: [
      "09:00",
      "09:30",
      "10:00",
      "10:30",
      "11:00",
      "11:30",
      "12:00",
      "12:30",
      "16:00",
      "16:30",
      "17:00",
      "17:30",
      "18:00",
      "18:30"
    ],
    hours: [
      { days: "Monday – Saturday", time: "9:00 AM – 1:00 PM, 4:00 PM – 8:00 PM" },
      { days: "Sunday", time: "Closed (Emergency On-Call 24/7)" }
    ],
    weekHours: [
      { day: "Mon", time: "9:00 AM – 1:00 PM, 4:00 PM – 8:00 PM" },
      { day: "Tue", time: "9:00 AM – 1:00 PM, 4:00 PM – 8:00 PM" },
      { day: "Wed", time: "9:00 AM – 1:00 PM, 4:00 PM – 8:00 PM" },
      { day: "Thu", time: "9:00 AM – 1:00 PM, 4:00 PM – 8:00 PM" },
      { day: "Fri", time: "9:00 AM – 1:00 PM, 4:00 PM – 8:00 PM" },
      { day: "Sat", time: "9:00 AM – 1:00 PM, 4:00 PM – 8:00 PM" },
      { day: "Sun", time: "Closed (24/7 Emergency On-Call)" }
    ]
  },
  nav: [
    { href: "#services", label: "Services" },
    { href: "#doctors", label: "Doctors" },
    { href: "#queue", label: "Live Queue" },
    { href: "#visit", label: "Timings & Map" },
    { href: "#bookings", label: "Bookings", count: true }
  ],
  hero: {
    kicker: "Camp, Pune · Clinic hours: Monday to Saturday",
    title: "Healthcare on time,",
    titleEmphasis: "without the waiting room.",
    body: "From general consultations to cardiology, choose a doctor and reserve an appointment at a time that works for you. Bring any previous reports, if available.",
    primaryCta: "Book an Appointment",
    secondaryCta: "Meet Our Doctors",
    callCta: "Call clinic"
  },
  services: [
    {
      id: "general",
      title: "General Consultation",
      specialty: "General Physician",
      text: "Consultations for fever, colds, blood pressure, diabetes, and other common health concerns.",
      icon: "stethoscope"
    },
    {
      id: "cardiology",
      title: "Cardiology",
      specialty: "Cardiologist",
      text: "Blood pressure, chest discomfort, and cardiac check-ups. For emergencies, go directly to the nearest ER — do not wait.",
      icon: "heart-pulse"
    },
    {
      id: "dermatology",
      title: "Dermatology",
      specialty: "Dermatologist",
      text: "Consultations for skin allergies, acne, and rashes. You may share photos with your doctor if helpful.",
      icon: "sun"
    },
    {
      id: "orthopedics",
      title: "Orthopedics",
      specialty: "Orthopedics",
      text: "Joint pain, sprain, and back pain. Please bring any existing X-ray or MRI files.",
      icon: "bone"
    },
    {
      id: "gynecology",
      title: "Gynecology",
      specialty: "Gynecologist",
      text: "Private consultations for menstrual concerns, pregnancy, and women's health.",
      icon: "user"
    },
    {
      id: "pediatrics",
      title: "Pediatrics",
      specialty: "Pediatrician",
      text: "Child fever, vaccinations, and growth assessments. Please bring your child's vaccination card.",
      icon: "baby"
    }
  ],
  doctors: [
    {
      id: "ananya-rao",
      name: "Dr. Ananya Rao",
      specialty: "General Physician",
      qualifications: "MBBS, MD (Internal Medicine)",
      experienceYears: 11,
      languages: ["Hindi", "English", "Marathi"],
      fee: 500,
      bio: "General physician for fever, diabetes, blood pressure, and routine OPD consultations. Treatment plans explained in clear, simple terms."
    },
    {
      id: "vikram-shah",
      name: "Dr. Vikram Shah",
      specialty: "Cardiologist",
      qualifications: "MBBS, MD, DM (Cardiology)",
      experienceYears: 14,
      languages: ["Hindi", "English", "Gujarati"],
      fee: 900,
      bio: "Blood pressure follow-ups, ECG reviews, and cardiac risk consultations. For chest pain emergencies, go to the nearest emergency department."
    },
    {
      id: "meera-iyer",
      name: "Dr. Meera Iyer",
      specialty: "Dermatologist",
      qualifications: "MBBS, MD (Dermatology)",
      experienceYears: 9,
      languages: ["Hindi", "English", "Tamil"],
      fee: 700,
      bio: "Clinical dermatology covering allergies, acne, and chronic skin conditions. Please note the names of any creams or medications currently in use."
    },
    {
      id: "arjun-patel",
      name: "Dr. Arjun Patel",
      specialty: "Orthopedics",
      qualifications: "MBBS, MS (Orthopedics)",
      experienceYears: 12,
      languages: ["Hindi", "English", "Gujarati"],
      fee: 800,
      bio: "Consultations for knee and back pain, sports injuries, and sprains. Please bring any previous X-rays or MRI reports."
    },
    {
      id: "neha-kulkarni",
      name: "Dr. Neha Kulkarni",
      specialty: "Gynecologist",
      qualifications: "MBBS, MS (Obstetrics & Gynecology)",
      experienceYears: 10,
      languages: ["Hindi", "English", "Marathi"],
      fee: 800,
      bio: "Antenatal care, menstrual health, and routine women's health consultations."
    },
    {
      id: "sameer-khan",
      name: "Dr. Sameer Khan",
      specialty: "Pediatrician",
      qualifications: "MBBS, MD (Pediatrics)",
      experienceYears: 8,
      languages: ["Hindi", "English", "Urdu"],
      fee: 600,
      bio: "Care for childhood illnesses, vaccinations, and growth. Please bring your child's vaccination card."
    }
  ],
  steps: [
    {
      icon: "stethoscope",
      title: "Choose a Doctor",
      text: "Browse by specialty and select the doctor you would like to consult."
    },
    {
      icon: "calendar-check",
      title: "Choose a Date & Slot",
      text: "Choose a morning or evening slot. Each slot is locked immediately upon booking."
    },
    {
      icon: "map-pin",
      title: "Visit the Clinic",
      text: "Arrive at the MG Road clinic with your token number. Please reach 10 minutes before your scheduled slot."
    }
  ],
  testimonials: [
    {
      quote: "Dr. Rao explained my blood pressure readings in clear, simple terms. The wait was minimal — I received a WhatsApp alert 15 minutes before my token was called.",
      name: "Ritu S.",
      area: "Camp, Pune",
      visit: "General Consultation · BP Review",
      rating: 5
    },
    {
      quote: "My child had a fever and we got a same-day slot. The staff calmly guided us on what to bring, and the 7-day follow-up was entirely free.",
      name: "Imran Q.",
      area: "Kondhwa, Pune",
      visit: "Pediatrics · Child Fever",
      rating: 5
    },
    {
      quote: "The skin allergy consultation was thorough. No unnecessary tests were pushed — the doctor took a detailed history first. Well worth the visit from Swargate.",
      name: "Pooja M.",
      area: "Swargate, Pune",
      visit: "Dermatology · Skin Allergy",
      rating: 5
    }
  ],
  packages: [
    {
      id: "pkg-fever",
      title: "Fever & Infection Panel",
      price: 699,
      mrp: 1200,
      tests: "CBC, Malaria, Dengue NS1, Urine Routine",
      turnaround: "Same-day report on WhatsApp",
      doctorId: "ananya-rao"
    },
    {
      id: "pkg-diabetes",
      title: "Diabetes & BP Care Package",
      price: 999,
      mrp: 1800,
      tests: "Fasting & PP Sugar, HbA1c, Lipid Profile, Creatinine + Physician Review",
      turnaround: "Report in 6 hours + Free Doctor Review",
      doctorId: "ananya-rao"
    },
    {
      id: "pkg-fullbody",
      title: "Full Body Health Checkup",
      price: 1499,
      mrp: 2999,
      tests: "65+ Parameters (CBC, Liver, Kidney, Thyroid, Sugar, Vitamin D & B12)",
      turnaround: "Morning sample + Digital PDF in Patient Portal",
      doctorId: "vikram-shah"
    }
  ],
  faqs: [
    {
      cat: "Booking",
      q: "Do I need a prior appointment, or can I walk in?",
      a: "Walk-in patients are always welcome. However, booking a slot online or via WhatsApp gives you a confirmed token number, eliminates waiting room time, and sends you a 15-minute advance alert before your turn."
    },
    {
      cat: "Booking",
      q: "How do I book an appointment?",
      a: "Select a doctor, enter your 10-digit mobile number, choose a date and time slot, and confirm. You receive an instant token number and a WhatsApp confirmation. The entire process takes under 60 seconds."
    },
    {
      cat: "Booking",
      q: "How do I cancel or reschedule my appointment?",
      a: "Open the Bookings section on this page or log in to your Patient Portal. Tap Cancel or Change Slot against your booking. You can also reply '2' to your WhatsApp booking confirmation to cancel immediately."
    },
    {
      cat: "Booking",
      q: "Can I book for a family member?",
      a: "Yes. During booking, enter the patient's name and age for the family member. The Patient Portal supports up to four family profiles under a single mobile number, so all records are accessible in one place."
    },
    {
      cat: "Fees",
      q: "What are the consultation fees?",
      a: "Fees start at ₹350 and vary by specialist. Each doctor's card displays the exact OPD fee before you book. There are no hidden charges — the fee shown is the fee you pay at the clinic counter."
    },
    {
      cat: "Fees",
      q: "Is follow-up consultation free?",
      a: "Yes. If you return for the same complaint within 7 days of your original consultation, the follow-up is completely free of charge (₹0). This applies to all doctors at all branches."
    },
    {
      cat: "Fees",
      q: "What payment methods are accepted?",
      a: "We accept UPI (GPay, PhonePe, Paytm, any UPI app), debit and credit cards, and cash. Digital OPD receipts and prescriptions are issued automatically and are valid for insurance reimbursement claims."
    },
    {
      cat: "Clinic",
      q: "What are the clinic hours?",
      a: "Monday to Saturday: 9:00 AM – 1:00 PM and 4:00 PM – 8:00 PM. The clinic is closed on Sundays. A 24/7 AI Receptionist and emergency helpline remain active at all times."
    },
    {
      cat: "Clinic",
      q: "Is parking available?",
      a: "Yes. Dedicated two-wheeler and four-wheeler parking is available directly outside 214 MG Road, Camp, Pune. Parking is complimentary for patients visiting the clinic."
    },
    {
      cat: "Clinic",
      q: "Do I need to bring previous reports or prescriptions?",
      a: "It is helpful but not mandatory. If you have prior lab reports, X-rays, MRI scans, or a list of current medications, please bring them along. Consultations proceed normally even without prior documents."
    },
    {
      cat: "Clinic",
      q: "What should I do in a medical emergency?",
      a: "Do not wait for a clinic slot. For chest pain, difficulty breathing, heavy bleeding, loss of consciousness, or any life-threatening symptom, call emergency services immediately or proceed directly to the nearest emergency room."
    },
    {
      cat: "Clinic",
      q: "Does the clinic accept insurance or CGHS?",
      a: "We issue detailed digital receipts and prescriptions that are accepted for reimbursement by all major insurers including Star Health, HDFC ERGO, ICICI Lombard, and CGHS. Direct cashless settlement is available for select TPA networks."
    }
  ],
  messages: {
    name: "Please enter your name (minimum 2 characters).",
    phone: "Please enter a valid 10-digit mobile number.",
    doctor: "Please select a doctor.",
    date: "Please choose a date.",
    pastDate: "Bookings cannot be made for past dates.",
    closed: "The clinic is closed on this day. Please choose another date.",
    slot: "Please select a time slot.",
    clash: "You already have a booking at this time slot.",
    taken: "This slot has just been booked. Please choose a different time.",
    saved: "Booking save ho gayi.",
    cancelled: "Booking cancel ho gayi.",
    enquiryName: "Please enter your name.",
    enquiryPhone: "Please enter a valid 10-digit mobile number.",
    enquiryMessage: "Please provide a brief message.",
    enquirySaved: "Your message has been received. The clinic will contact you shortly.",
    emptyBookings: "No active bookings found. Book a slot using the doctors section above.",
    pickFirst: "Please select a doctor and date first.",
    dayOver: "All slots for this day are taken. Please try the next available date.",
    slotsOpen: "Slots available today",
    slotsFull: "All slots full today",
    dayFinished: "Today's OPD has ended",
    closedToday: "Closed today",
    bookCta: "Book a Slot",
    cancelCta: "Cancel",
    filterAll: "All",
    age: "Please enter age as a number.",
    problem: "Please describe your symptoms so the doctor can prepare in advance.",
    rescheduled: "Your appointment has been rescheduled."
  }
};

const doctorExtras = {
  "ananya-rao": {
    group: "General",
    location: "Pune",
    gender: "Female",
    regNo: "MMC-2015-4821",
    timing: "Mon–Sat, 9:00 AM – 1:00 PM",
    rating: 4.8,
    reviewCount: 126,
    reviews: [
      { name: "Ritu S.", text: "BP follow-up was clear and thorough. Next appointment slot was also suggested." },
      { name: "Aman K.", text: "The doctor explained my fever treatment plan in simple terms." }
    ]
  },
  "vikram-shah": {
    group: "Cardiology",
    location: "Pune",
    gender: "Male",
    regNo: "MMC-2012-1934",
    timing: "Mon–Sat, 4:00 PM – 7:00 PM",
    rating: 4.9,
    reviewCount: 98,
    reviews: [
      { name: "Pooja M.", text: "ECG reviewed line by line. No unnecessary tests were ordered." }
    ]
  },
  "meera-iyer": {
    group: "Skin",
    location: "Pune",
    gender: "Female",
    regNo: "MMC-2017-6210",
    timing: "Tue–Sat, 11:00 AM – 2:00 PM",
    rating: 4.7,
    reviewCount: 141,
    reviews: [
      { name: "Neha V.", text: "I understood what was causing my allergy, and the doctor wrote down the cream name." }
    ]
  },
  "arjun-patel": {
    group: "Ortho",
    location: "Bhiwadi",
    gender: "Male",
    regNo: "RMC-2014-3309",
    timing: "Mon–Fri, 10:00 AM – 1:00 PM",
    rating: 4.6,
    reviewCount: 77,
    reviews: [
      { name: "Rohit D.", text: "I found an appointment for my knee pain at the Bhiwadi branch that same week." }
    ]
  },
  "neha-kulkarni": {
    group: "Gynecology",
    location: "Jaipur",
    gender: "Female",
    regNo: "RMC-2016-7742",
    timing: "Mon–Sat, 9:30 AM – 1:00 PM",
    rating: 4.8,
    reviewCount: 110,
    reviews: [
      { name: "Kavita J.", text: "The Jaipur clinic had short wait times and a private consultation room." }
    ]
  },
  "sameer-khan": {
    group: "Pediatrics",
    location: "Jaipur",
    gender: "Male",
    regNo: "RMC-2018-5518",
    timing: "Mon–Sat, 4:00 PM – 7:00 PM",
    rating: 4.9,
    reviewCount: 156,
    reviews: [
      { name: "Imran Q.", text: "My child was seen for a fever the same day, and the vaccination card was updated." }
    ]
  }
};

CareWellData.doctors.forEach((doctor) => Object.assign(doctor, doctorExtras[doctor.id]));

CareWellData.doctors.push(
  {
    id: "kabir-jain",
    name: "Dr. Kabir Jain",
    specialty: "Dentist",
    group: "Dental",
    location: "Bhiwadi",
    gender: "Male",
    regNo: "DCI-2019-2084",
    timing: "Mon–Sat, 10:00 AM – 2:00 PM",
    qualifications: "BDS, MDS (Conservative Dentistry)",
    experienceYears: 7,
    languages: ["Hindi", "English"],
    fee: 350,
    rating: 4.5,
    reviewCount: 84,
    bio: "Dental consultations for tooth pain, fillings, and cleaning. X-rays are available at the clinic.",
    reviews: [{ name: "Sana A.", text: "I got an appointment for my tooth pain quickly, and the bill matched the listed fee." }]
  },
  {
    id: "leela-nair",
    name: "Dr. Leela Nair",
    specialty: "ENT",
    group: "ENT",
    location: "Jaipur",
    gender: "Female",
    regNo: "RMC-2013-8841",
    timing: "Mon–Fri, 9:00 AM – 12:30 PM",
    qualifications: "MBBS, MS (ENT)",
    experienceYears: 13,
    languages: ["Hindi", "English", "Malayalam"],
    fee: 650,
    rating: 4.7,
    reviewCount: 91,
    bio: "Consultations for ear pain, sinus conditions, and throat infections. Please bring any previous hearing reports.",
    reviews: [{ name: "Manish G.", text: "Sinus diagnosis was clear and non-invasive. No pressure for surgery." }]
  }
);

CareWellData.services.push(
  {
    id: "dental",
    title: "Dental",
    specialty: "Dentist",
    text: "Dental care for tooth pain, fillings, and cleaning with Dr. Jain at the Bhiwadi branch.",
    icon: "smile"
  },
  {
    id: "ent",
    title: "ENT",
    specialty: "ENT",
    text: "Ear, nose, throat. Jaipur branch pe Dr. Nair.",
    icon: "ear"
  }
);

CareWellData.clinic.slotCapacity = 4;
CareWellData.clinic.slotLoad = {
  "ananya-rao": { "11:30": 2, "12:00": 4 },
  "vikram-shah": { "10:00": 3 },
  "kabir-jain": { "09:30": 2 }
};
CareWellData.clinic.nearLocation = "Pune";

CareWellData.records = {
  family: [
    { id: "riya", name: "Riya Sharma", patientId: "CW-2048", age: 28, relation: "Self", phone: "9811111111" },
    { id: "papa", name: "Suresh Sharma", patientId: "CW-1980", age: 58, relation: "Papa", phone: "9811111111" },
    { id: "mummy", name: "Lata Sharma", patientId: "CW-1988", age: 54, relation: "Mummy", phone: "9811111111" },
    { id: "baccha", name: "Aarav Sharma", patientId: "CW-2210", age: 6, relation: "Baccha", phone: "9811111111" }
  ],
  prescriptions: [
    { id: "rx-1", patientId: "CW-2048", date: "2026-11-12", doctor: "Dr. Ananya Rao", text: "Paracetamol 500 mg, 1 tablet after food, 3 days. ORS. Review if fever stays." },
    { id: "rx-2", patientId: "CW-1980", date: "2026-05-20", doctor: "Dr. Vikram Shah", text: "Continue BP medicine. Low salt. Repeat BP checkup in 6 months." }
  ],
  reports: [
    { id: "rep-1", patientId: "CW-2048", date: "2026-11-10", type: "X-Ray", name: "Chest X-Ray", note: "No acute finding. Physician correlation." },
    { id: "rep-2", patientId: "CW-1980", date: "2026-11-02", type: "Blood Test", name: "Sugar Report", note: "Fasting 118 mg/dL. Follow-up with physician." },
    { id: "rep-3", patientId: "CW-2210", date: "2026-10-18", type: "Blood Test", name: "CBC", note: "Hemoglobin 11.8 g/dL." }
  ],
  visits: [
    { patientId: "CW-2048", date: "2026-11-12", label: "Fever" },
    { patientId: "CW-2048", date: "2026-11-10", label: "X-Ray" },
    { patientId: "CW-2048", date: "2026-11-05", label: "Checkup" },
    { patientId: "CW-1980", date: "2026-05-20", label: "BP checkup" },
    { patientId: "CW-2210", date: "2026-10-18", label: "Vaccine" }
  ],
  followups: [
    { id: "fu-1", patient: "Suresh Sharma", phone: "9811111111", reason: "BP follow-up due after 6 months", due: "This week" },
    { id: "fu-2", patient: "Aarav Sharma", phone: "9811111111", reason: "Vaccination reminder", due: "Next month" },
    { id: "fu-3", patient: "Lata Sharma", phone: "9811111111", reason: "Diabetes follow-up", due: "15 din" }
  ],
  queue: { doctorId: "ananya-rao", current: 8, yourToken: 12, minutes: 30 },
  calls: [
    { id: "call-1", name: "Ritu Sharma", phone: "9845011122", reason: "Call miss ho gaya, booking confirm karni thi", status: "Missed" },
    { id: "call-2", name: "Imran Qureshi", phone: "9765432109", reason: "Slot change pooch rahe the", status: "Missed" }
  ],
  pricing: [
    {
      plan: "Starter",
      price: 1499,
      period: "per month",
      subtitle: "For independent practitioners and small clinics",
      features: [
        "Live OPD Token System",
        "WhatsApp Auto-Booking",
        "Up to 3 Doctors",
        "Patient Portal & Rx Download",
        "24/7 AI Chat Assistant",
        "Setup in 3 days"
      ],
      highlight: false
    },
    {
      plan: "Clinic Pro",
      price: 2999,
      period: "per month",
      subtitle: "Most popular · Multi-specialty clinics",
      features: [
        "Everything in Starter",
        "AI Calling (Missed Call Recovery)",
        "Owner & Receptionist Live Desk",
        "Unlimited Doctors",
        "Digital Prescription PDF",
        "White-label Clinic Domain",
        "Priority WhatsApp Support"
      ],
      highlight: true
    },
    {
      plan: "Multi-Branch",
      price: 5999,
      period: "per month",
      subtitle: "Hospital chains & diagnostic centers",
      features: [
        "Everything in Clinic Pro",
        "Up to 5 Clinic Branches",
        "Centralized Revenue Analytics",
        "Custom Lab & Pharmacy Sync",
        "Dedicated Account Manager"
      ],
      highlight: false
    }
  ],
  ownerTestimonials: [
    {
      name: "Dr. Ramesh Gupta",
      clinic: "Gupta Orthopedic Clinic, Bhopal",
      quote: "Our waiting room used to have 15 patients sitting at any time. Now it's down to 3–4. Patients tell us that checking the live token from home makes the whole visit far more convenient.",
      stat: "75% reduction in waiting room congestion",
      beforeAfter: "Before: 90 min wait → After: 15 min wait",
      avatar: "RG"
    },
    {
      name: "Dr. Priya Nair",
      clinic: "Nair Pediatrics, Kochi",
      quote: "We started recovering missed calls immediately. Within the first month, 40 new patients were added who had previously gone to other clinics simply because nobody picked up the phone.",
      stat: "+40 patients/month recovered",
      beforeAfter: "Before: 35% missed calls → After: 92% booked",
      avatar: "PN"
    }
  ]
};
