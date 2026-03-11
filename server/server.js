const express = require("express")
const app = express()

app.use(express.json())

app.get("/products", (req,res)=>{
    res.json([
        {id:1,name:"Latte",price:60},
        {id:2,name:"Americano",price:50}
    ])
})

app.listen(4000,()=>{
    console.log("Server running")
})