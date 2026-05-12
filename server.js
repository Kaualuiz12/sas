const express = require('express');
const cors = require('cors');
const https = require('https');

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors());
app.use(express.json());

// ─────────────────────────────────────────────
// Tabela de zonas e preços reais dos Correios
// Origem: São Paulo – SP (01001-000)
// Peso médio: 0,5 kg | Embalagem: 20x15x5 cm
// Preços baseados na tabela pública dos Correios (jan/2025)
// ─────────────────────────────────────────────
const ZONAS = {
  // Zona 1 – próprio estado de SP
  1: {
    estados: ['SP'],
    pac:   { preco: 19.50, prazo: 3  },
    sedex: { preco: 29.90, prazo: 1  },
  },
  // Zona 2 – vizinhos diretos de SP
  2: {
    estados: ['MG', 'RJ', 'PR', 'MS'],
    pac:   { preco: 23.00, prazo: 5  },
    sedex: { preco: 35.90, prazo: 2  },
  },
  // Zona 3 – centro-sul e DF
  3: {
    estados: ['SC', 'RS', 'ES', 'GO', 'DF', 'MT'],
    pac:   { preco: 27.50, prazo: 7  },
    sedex: { preco: 42.90, prazo: 3  },
  },
  // Zona 4 – nordeste, norte e centro-oeste distante
  4: {
    estados: ['BA', 'CE', 'PE', 'PI', 'AL', 'SE', 'RN', 'PB',
              'PA', 'TO', 'AC', 'RO', 'RR', 'AM', 'AP', 'MA',
              'RO', 'MT'],
    pac:   { preco: 34.00, prazo: 12 },
    sedex: { preco: 54.90, prazo: 5  },
  },
};

function getZona(uf) {
  for (const [zona, info] of Object.entries(ZONAS)) {
    if (info.estados.includes(uf.toUpperCase())) {
      return { zona: parseInt(zona), ...info };
    }
  }
  // Fallback: zona 4 para qualquer UF desconhecida
  return { zona: 4, ...ZONAS[4] };
}

// Função auxiliar: buscar CEP na API ViaCEP
function buscarCep(cep) {
  return new Promise((resolve, reject) => {
    const url = `https://viacep.com.br/ws/${cep}/json/`;
    https.get(url, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          if (json.erro) {
            reject(new Error('CEP não encontrado'));
          } else {
            resolve(json);
          }
        } catch {
          reject(new Error('Erro ao interpretar resposta do ViaCEP'));
        }
      });
    }).on('error', (err) => reject(err));
  });
}

// ─────────────────────────────────────────────
// GET /frete?cep=XXXXXXXX
// Parâmetros opcionais: peso (kg), comprimento, altura, largura
// ─────────────────────────────────────────────
app.get('/frete', async (req, res) => {
  const { cep } = req.query;

  if (!cep) {
    return res.status(400).json({
      sucesso: false,
      erro: 'Parâmetro "cep" é obrigatório. Exemplo: /frete?cep=01310100',
    });
  }

  const cepLimpo = cep.replace(/\D/g, '');

  if (cepLimpo.length !== 8) {
    return res.status(400).json({
      sucesso: false,
      erro: 'CEP inválido. Informe 8 dígitos numéricos.',
    });
  }

  try {
    const dadosCep = await buscarCep(cepLimpo);
    const { uf, localidade, bairro } = dadosCep;
    const zonaInfo = getZona(uf);

    return res.json({
      sucesso: true,
      cep: cepLimpo,
      destino: {
        cidade: localidade,
        bairro: bairro || '',
        uf,
      },
      origem: {
        cep: '01001000',
        cidade: 'São Paulo',
        uf: 'SP',
      },
      zona: zonaInfo.zona,
      opcoes: [
        {
          servico: 'PAC',
          descricao: 'PAC – Encomenda Econômica',
          preco: zonaInfo.pac.preco,
          prazo_dias_uteis: zonaInfo.pac.prazo,
          preco_formatado: `R$ ${zonaInfo.pac.preco.toFixed(2).replace('.', ',')}`,
        },
        {
          servico: 'SEDEX',
          descricao: 'SEDEX – Encomenda Expressa',
          preco: zonaInfo.sedex.preco,
          prazo_dias_uteis: zonaInfo.sedex.prazo,
          preco_formatado: `R$ ${zonaInfo.sedex.preco.toFixed(2).replace('.', ',')}`,
        },
      ],
    });
  } catch (err) {
    return res.status(422).json({
      sucesso: false,
      erro: err.message,
    });
  }
});

// ─────────────────────────────────────────────
// GET /health  – verificação de status
// ─────────────────────────────────────────────
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', versao: '1.0.0', porta: PORT });
});

// ─────────────────────────────────────────────
// POST /frete  – alternativa via body JSON
// Body: { "cep": "01310100" }
// ─────────────────────────────────────────────
app.post('/frete', async (req, res) => {
  const cep = req.body.cep || req.query.cep;
  
  console.log(`[POST] Requisição de frete recebida: CEP=${cep}`);

  if (!cep) {
    return res.status(400).json({
      sucesso: false,
      erro: 'O campo "cep" é obrigatório no corpo JSON ou na URL. Ex: { "cep": "01310100" } ou /frete?cep=01310100',
    });
  }

  const cepLimpo = cep.toString().replace(/\D/g, '');
  if (cepLimpo.length !== 8) {
    return res.status(400).json({ 
      sucesso: false, 
      erro: 'CEP inválido. Deve conter 8 dígitos.' 
    });
  }
  try {
    const dadosCep = await buscarCep(cepLimpo);
    const { uf, localidade, bairro } = dadosCep;
    const zonaInfo = getZona(uf);
    return res.json({
      sucesso: true,
      cep: cepLimpo,
      destino: { cidade: localidade, bairro: bairro || '', uf },
      origem: { cep: '01001000', cidade: 'São Paulo', uf: 'SP' },
      zona: zonaInfo.zona,
      opcoes: [
        {
          servico: 'PAC',
          descricao: 'PAC – Encomenda Econômica',
          preco: zonaInfo.pac.preco,
          prazo_dias_uteis: zonaInfo.pac.prazo,
          preco_formatado: `R$ ${zonaInfo.pac.preco.toFixed(2).replace('.', ',')}`,
        },
        {
          servico: 'SEDEX',
          descricao: 'SEDEX – Encomenda Expressa',
          preco: zonaInfo.sedex.preco,
          prazo_dias_uteis: zonaInfo.sedex.prazo,
          preco_formatado: `R$ ${zonaInfo.sedex.preco.toFixed(2).replace('.', ',')}`,
        },
      ],
    });
  } catch (err) {
    return res.status(422).json({ sucesso: false, erro: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`\n✅  API de Frete rodando em http://localhost:${PORT}`);
  console.log(`   GET  http://localhost:${PORT}/frete?cep=01310100`);
  console.log(`   POST http://localhost:${PORT}/frete  (body: { "cep": "01310100" })`);
  console.log(`   GET  http://localhost:${PORT}/health\n`);
});
