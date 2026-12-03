import React, { useState } from 'react';
import Header from './components/Header';
import InputSection from './components/InputSection';
import ResultSection from './components/ResultSection';
import { extractProductData } from './services/geminiService';
import { AppState, WooProduct } from './types';
import { AlertCircle } from 'lucide-react';

const App: React.FC = () => {
  const [appState, setAppState] = useState<AppState>(AppState.IDLE);
  const [productsData, setProductsData] = useState<WooProduct[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Brand Management State
  const [useBrand, setUseBrand] = useState(false);
  const [brandName, setBrandName] = useState('');
  
  // ID Management State
  const [startId, setStartId] = useState('');

  // SKU Prefix State
  const [skuPrefix, setSkuPrefix] = useState('NATSU-');

  // Image Management State
  const [removeLastN, setRemoveLastN] = useState('0');

  // Price Formula State
  const [priceFormula, setPriceFormula] = useState('');

  const getMultiplier = (formula: string): number => {
    try {
      if (!formula.trim()) return 1;
      const sanitized = formula.replace(/[^0-9+\-*/().%\s]/g, '');
      const expression = sanitized.replace(/(\d+(?:\.\d+)?)%/g, '($1/100)');
      const func = new Function(`return (${expression})`);
      const result = func();
      return typeof result === 'number' && !isNaN(result) ? result : 1;
    } catch (e) {
      console.warn("Invalid formula", e);
      return 1;
    }
  };

  const applyPriceFormula = (priceStr: string, multiplier: number): string => {
     if (!priceStr) return '';
     const cleanStr = priceStr.replace(/[^0-9.]/g, '');
     const val = parseFloat(cleanStr);
     if (isNaN(val)) return priceStr;
     return Math.ceil(val * multiplier).toString();
  };

  const cleanOptionValue = (val: string, productName: string, categoryName: string): string => {
    let clean = val.replace(/[【】\[\]]/g, '').trim();
    const prefixes = [productName, categoryName].filter(p => !!p && p.length > 2);
    prefixes.sort((a, b) => b.length - a.length);
    for (const prefix of prefixes) {
        if (clean.startsWith(prefix)) {
            clean = clean.substring(prefix.length).trim();
        }
    }
    clean = clean.replace(/^[ \-_|:/]+/, '').trim();
    return clean || val;
  };

  const handleAnalyze = async (inputs: string[]) => {
    setAppState(AppState.PROCESSING);
    setErrorMessage(null);
    setProductsData([]);

    try {
      const promises = inputs.map(html => extractProductData(html));
      const results = await Promise.allSettled(promises);
      
      const successfulProducts: WooProduct[] = [];
      let failCount = 0;
      const multiplier = getMultiplier(priceFormula);

      results.forEach(result => {
        if (result.status === 'fulfilled') {
          let product = result.value;
          product.original_name = product.name;

          if (product.variations) {
            // Logic for Chair Edition:
            // 1. Filter out '前班' (Qian Ban)
            product.variations = product.variations.filter(v => !v.option_value.includes('前班'));
            
            // 2. Rename specific terms and clean values
            product.variations = product.variations.map(v => {
               let newVal = cleanOptionValue(v.option_value, product.name, product.product_category_name || '');
               
               // Chair Specific Replacements
               if (newVal.includes('大班')) {
                   newVal = newVal.replace(/大班/g, '頭枕款');
               }
               if (newVal.includes('中班')) {
                   newVal = newVal.replace(/中班/g, '無頭枕款');
               }

               return {
                  ...v,
                  option_value: newVal
               };
            });
          }

          if (multiplier !== 1) {
              if (product.regular_price) product.regular_price = applyPriceFormula(product.regular_price, multiplier);
              if (product.sale_price) product.sale_price = applyPriceFormula(product.sale_price, multiplier);
              if (product.variations) {
                  product.variations = product.variations.map(v => ({
                      ...v,
                      price: applyPriceFormula(v.price, multiplier)
                  }));
              }
          }

          if (useBrand && brandName.trim().length > 0) {
              const cleanedBrand = brandName.trim();
              const categoryName = product.product_category_name || '商品';
              const series = product.design_series || '現代系列 | Modern';
              product.brand = cleanedBrand;
              product.name = `${cleanedBrand} ${categoryName}`;
              if (product.short_description) {
                 product.short_description = product.short_description.replace(
                    /(<li>\s*設計系列\s*:\s*)(.*?)(<\/li>)/gi,
                    `$1${series}$3`
                 );
              }
              const hierarchy = product.categories || '';
              const multipartCategory = [cleanedBrand, `${cleanedBrand} > ${series}`, hierarchy].filter(Boolean).join(', ');
              product.categories = multipartCategory;
          }
          successfulProducts.push(product);
        } else {
          failCount++;
          console.error("Analysis Failed:", result.reason);
        }
      });

      if (successfulProducts.length > 0) {
        setProductsData(successfulProducts);
        setAppState(AppState.SUCCESS);
        if (failCount > 0) setErrorMessage(`部分成功：${successfulProducts.length} 個成功，${failCount} 個失敗。`);
      } else {
        setAppState(AppState.ERROR);
        setErrorMessage("解析失敗。");
      }
    } catch (error) {
      setAppState(AppState.ERROR);
      setErrorMessage("系統發生錯誤。");
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <Header />
      <main className="flex-grow max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {appState === AppState.IDLE && (
           <div className="bg-gradient-to-r from-amber-500 to-amber-600 rounded-xl p-6 text-white shadow-lg">
             <h2 className="text-2xl font-bold mb-2">快速將 1688 商品轉換為 WooCommerce CSV (椅專用)</h2>
             <p className="opacity-90 max-w-2xl">
               自動過濾「前班」，並將「大班」轉換為「頭枕款」、「中班」轉換為「無頭枕款」。支援 1688 規格提取與 Offer ID 追蹤。
             </p>
           </div>
        )}
        <InputSection 
          onAnalyze={handleAnalyze} 
          isProcessing={appState === AppState.PROCESSING}
          useBrand={useBrand}
          setUseBrand={setUseBrand}
          brandName={brandName}
          setBrandName={setBrandName}
          startId={startId}
          setStartId={setStartId}
          skuPrefix={skuPrefix}
          setSkuPrefix={setSkuPrefix}
          removeLastN={removeLastN}
          setRemoveLastN={setRemoveLastN}
          priceFormula={priceFormula}
          setPriceFormula={setPriceFormula}
        />
        {(appState === AppState.ERROR || (appState === AppState.SUCCESS && errorMessage)) && (
          <div className={`border-l-4 p-4 rounded-r-lg flex items-start ${appState === AppState.ERROR ? 'bg-red-50 border-red-500' : 'bg-yellow-50 border-yellow-500'}`}>
            <AlertCircle className={`w-5 h-5 mt-0.5 mr-3 flex-shrink-0 ${appState === AppState.ERROR ? 'text-red-500' : 'text-yellow-600'}`} />
            <div>
              <h3 className={`font-medium ${appState === AppState.ERROR ? 'text-red-800' : 'text-yellow-800'}`}>{appState === AppState.ERROR ? '發生錯誤' : '注意'}</h3>
              <p className={`text-sm mt-1 ${appState === AppState.ERROR ? 'text-red-700' : 'text-yellow-700'}`}>{errorMessage}</p>
            </div>
          </div>
        )}
        {appState === AppState.SUCCESS && productsData.length > 0 && (
          <div className="animate-fade-in-up">
            <h2 className="text-lg font-semibold text-slate-900 mb-4 flex items-center">
              <span className="bg-green-100 text-green-700 text-xs px-2 py-0.5 rounded-full mr-2">成功</span>
              轉換結果 ({productsData.length} 個商品)
            </h2>
            <ResultSection products={productsData} startId={startId} skuPrefix={skuPrefix} removeLastN={removeLastN} />
            <div className="mt-4 text-center">
               <button onClick={() => { setAppState(AppState.IDLE); setProductsData([]); setErrorMessage(null); }} className="text-amber-600 text-sm hover:underline">清除並處理新商品</button>
            </div>
          </div>
        )}
      </main>
      <footer className="bg-white border-t border-slate-200 py-6 mt-8">
        <div className="max-w-7xl mx-auto px-4 text-center text-slate-400 text-sm"><p>Designed for natsuhouse efficiency (Chair Edition).</p></div>
      </footer>
    </div>
  );
};

export default App;