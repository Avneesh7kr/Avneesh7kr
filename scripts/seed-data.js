'use strict';
// States & Union Territories of India with their LGD / Census state codes.
const STATES = [
  ['35', 'Andaman and Nicobar Islands'], ['28', 'Andhra Pradesh'], ['12', 'Arunachal Pradesh'], ['18', 'Assam'], ['10', 'Bihar'],
  ['04', 'Chandigarh'], ['22', 'Chhattisgarh'], ['38', 'Dadra and Nagar Haveli and Daman and Diu'], ['07', 'Delhi'], ['30', 'Goa'],
  ['24', 'Gujarat'], ['06', 'Haryana'], ['02', 'Himachal Pradesh'], ['01', 'Jammu and Kashmir'], ['20', 'Jharkhand'],
  ['29', 'Karnataka'], ['32', 'Kerala'], ['37', 'Ladakh'], ['31', 'Lakshadweep'], ['23', 'Madhya Pradesh'],
  ['27', 'Maharashtra'], ['14', 'Manipur'], ['17', 'Meghalaya'], ['15', 'Mizoram'], ['13', 'Nagaland'],
  ['21', 'Odisha'], ['34', 'Puducherry'], ['03', 'Punjab'], ['08', 'Rajasthan'], ['11', 'Sikkim'],
  ['33', 'Tamil Nadu'], ['36', 'Telangana'], ['16', 'Tripura'], ['09', 'Uttar Pradesh'], ['05', 'Uttarakhand'],
  ['19', 'West Bengal'],
];

const DISTRICTS = {
  Uttarakhand: ['Almora', 'Bageshwar', 'Chamoli', 'Champawat', 'Dehradun', 'Haridwar', 'Nainital', 'Pauri Garhwal', 'Pithoragarh',
    'Rudraprayag', 'Tehri Garhwal', 'Udham Singh Nagar', 'Uttarkashi'],
  Haryana: ['Ambala', 'Bhiwani', 'Charkhi Dadri', 'Faridabad', 'Fatehabad', 'Gurugram', 'Hisar', 'Jhajjar', 'Jind', 'Kaithal', 'Karnal',
    'Kurukshetra', 'Mahendragarh', 'Nuh', 'Palwal', 'Panchkula', 'Panipat', 'Rewari', 'Rohtak', 'Sirsa', 'Sonipat', 'Yamunanagar'],
};

// Illustrative sub-district structure so the app is usable out of the box.
// Replace / extend with the official LGD lists through Locations > Import CSV.
const wards = (n) => Array.from({ length: n }, (_, i) => ({ type: 'WARD', name: `Ward ${i + 1}` }));
const SAMPLE_TREE = {
  'Uttarakhand/Haridwar': [
    { type: 'NAGAR_NIGAM', name: 'Nagar Nigam Haridwar', children: wards(6) },
    { type: 'NAGAR_NIGAM', name: 'Nagar Nigam Roorkee', children: wards(6) },
    { type: 'NAGAR_PALIKA', name: 'Nagar Palika Parishad Manglaur', children: wards(3) },
    { type: 'TEHSIL', name: 'Roorkee', children: [
      { type: 'BLOCK', name: 'Roorkee', children: [
        { type: 'VILLAGE', name: 'Salempur Rajputana' }, { type: 'VILLAGE', name: 'Dhandhera' }, { type: 'VILLAGE', name: 'Sunhera' },
      ] },
      { type: 'BLOCK', name: 'Bhagwanpur', children: [{ type: 'VILLAGE', name: 'Bhagwanpur' }, { type: 'VILLAGE', name: 'Chudiyala' }] },
    ] },
    { type: 'TEHSIL', name: 'Laksar', children: [{ type: 'BLOCK', name: 'Laksar', children: [{ type: 'VILLAGE', name: 'Laksar' }, { type: 'VILLAGE', name: 'Raisi' }] }] },
  ],
  'Uttarakhand/Dehradun': [
    { type: 'NAGAR_NIGAM', name: 'Nagar Nigam Dehradun', children: wards(6) },
    { type: 'NAGAR_NIGAM', name: 'Nagar Nigam Rishikesh', children: wards(3) },
    { type: 'CANTONMENT', name: 'Dehradun Cantonment Board', children: wards(2) },
    { type: 'TEHSIL', name: 'Vikasnagar', children: [{ type: 'BLOCK', name: 'Vikasnagar', children: [{ type: 'VILLAGE', name: 'Dhakrani' }, { type: 'VILLAGE', name: 'Kunja Grant' }] }] },
  ],
  'Haryana/Gurugram': [
    { type: 'NAGAR_NIGAM', name: 'Municipal Corporation Gurugram', children: wards(8) },
    { type: 'NAGAR_PALIKA', name: 'Municipal Council Sohna', children: wards(3) },
    { type: 'TEHSIL', name: 'Sohna', children: [{ type: 'BLOCK', name: 'Sohna', children: [{ type: 'VILLAGE', name: 'Raisina' }, { type: 'VILLAGE', name: 'Damdama' }, { type: 'VILLAGE', name: 'Abhaypur' }] }] },
    { type: 'TEHSIL', name: 'Pataudi', children: [{ type: 'BLOCK', name: 'Pataudi', children: [{ type: 'VILLAGE', name: 'Jamalpur' }, { type: 'VILLAGE', name: 'Bilaspur' }] }] },
  ],
};

module.exports = { STATES, DISTRICTS, SAMPLE_TREE };
